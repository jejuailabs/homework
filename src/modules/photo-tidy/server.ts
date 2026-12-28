import 'server-only';
import {randomBytes} from 'node:crypto';
import {bucket, db} from '@/lib/server/admin';
import {artworkPictures, exhibitionStorageLimit, settleExhibitionBytes} from '@/lib/server/exhibition-policy';
import {ApiError} from '@/lib/server/policy';
import {stableReadUrl} from '@/lib/server/signed-urls';
import {FILE_CACHE_CONTROL} from '@/lib/storage-cache';
import type {BookHost} from '../class-artbook/source';
import {FieldValue} from 'firebase-admin/firestore';
import {APPLY_BATCH, PLAIN, changes, RESTORE_BATCH, SCAN_BATCH, keysOf, recipeOf, type Outcome, type Recipe, type Scanned, type TidyList} from './policy';
import {finish, look, suggest, suggestAlone} from './render.mjs';

/**
 * 사진 다듬기: cuts the desk away, straightens, turns and clears artwork photos. The picture it was made from is always
 * kept (`tidy.original` on the artwork), a second round starts from that picture again, and 되돌리기 puts it back.
 * The exhibition and the class book both show the tidied picture, because both read the artwork's displayPath.
 */
type Data = Record<string, any>;
const now = () => new Date().toISOString();
const mine = (room: Data | undefined, host: BookHost) => !!room && room.ownerUid === host.ctx.uid && room.classId === host.classId;
const usable = (room: Data | undefined, host: BookHost) => mine(room, host) && ['open', 'closed'].includes(room!.status);
const picture = (a: Data | undefined) => !!a && a.mediaType !== 'video' && !a.videoPath && String(a.displayPath || '').startsWith('exhibition-assets/');
const photo = (a: Data | undefined) => picture(a) && a!.status === 'approved';
/** Whose store pays, and which room and work may change: a teacher's own choice, or the turn right after an upload. */
type Scope = {ownerUid: string; room: (room: Data | undefined) => boolean; work: (art: Data | undefined) => boolean};
const byTeacher = (host: BookHost): Scope => ({ownerUid: host.ctx.uid, room: room => usable(room, host), work: photo});
/** Putting a photo back is also for works waiting for approval and rooms not opened yet: photos are tidied as soon as they arrive. */
const backByTeacher = (host: BookHost): Scope => ({ownerUid: host.ctx.uid, room: room => mine(room, host), work: picture});
const source = (a: Data): {displayPath: string; thumbnailPath: string; width: number; height: number} => a.tidy?.original ?? {displayPath: a.displayPath, thumbnailPath: a.thumbnailPath || a.displayPath, width: a.width || 1, height: a.height || 1};
const read = async (path: string) => (await bucket().file(path).download())[0] as Buffer;
const inline = (bytes: Buffer) => 'data:image/webp;base64,' + bytes.toString('base64');
const pairs = (r: Recipe) => ({...r, corners: r.corners && [0, 2, 4, 6].map(i => [r.corners![i], r.corners![i + 1]])});
const refOf = (key: string) => {const [room, art] = key.split(':'); return db().doc(`exhibitions/${room}/artworks/${art}`);};

export async function list(host: BookHost): Promise<TidyList> {
  const rooms = (await db().collection('exhibitions').where('classId', '==', host.classId).get()).docs.filter(d => usable(d.data(), host));
  const items: (TidyList['items'][number] & {at: string})[] = []; let videos = 0;
  for (let i = 0; i < rooms.length; i += 10) await Promise.all(rooms.slice(i, i + 10).map(async room => {
    for (const doc of (await room.ref.collection('artworks').get()).docs) {
      const a = doc.data();
      if (a.status === 'approved' && (a.mediaType === 'video' || a.videoPath)) videos++;
      if (photo(a)) items.push({key: `${room.id}:${doc.id}`, title: String(a.title || '제목 없는 작품'), who: String(a.studentName || a.artistName || ''), room: String(room.data().title || '전시'), done: !!a.tidy, at: String(a.createdAt || '')});
    }
  }));
  return {classId: host.classId, className: host.className, videos, items: items.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key)).map(({at: _at, ...row}) => row)};
}
/** The asked artworks, each checked to be a photo in this teacher's own open or closed room of this class. */
async function artworks(host: BookHost, keys: string[], {room: open, work} = byTeacher(host)) {
  const roomIds = [...new Set(keys.map(k => k.split(':')[0]))];
  const [rooms, docs] = await Promise.all([db().getAll(...roomIds.map(r => db().doc('exhibitions/' + r))), db().getAll(...keys.map(refOf))]);
  const allowed = new Set(rooms.filter(r => open(r.data())).map(r => r.id));
  return keys.map((key, n) => {const a = docs[n].data(); return {key, art: allowed.has(key.split(':')[0]) && work(a) ? a! : null};});
}
const one = async (host: BookHost, key: unknown) => {const [found] = await artworks(host, keysOf([key], 1)); if (!found.art) throw new ApiError(404, '작품을 찾을 수 없어요. 전시실에서 내려갔는지 확인해 주세요.'); return {key: found.key, art: found.art};};

/** Looks at the small copies only, so a whole year of photos can be gone through quickly. */
export async function scan(host: BookHost, body: Data): Promise<{items: Scanned[]}> {
  const found = await artworks(host, keysOf(body.keys, SCAN_BATCH));
  return {items: await Promise.all(found.map(async ({key, art}): Promise<Scanned> => {
    const from = art && source(art), broken = {key, before: '', full: '', after: '', recipe: PLAIN, trust: 'none' as const, ratio: 1, error: true};
    if (!from) return broken;
    try {
      const [bytes, before, full] = await Promise.all([read(from.thumbnailPath), stableReadUrl(from.thumbnailPath), stableReadUrl(from.displayPath)]);
      const s = art.tidy ? {...(art.tidy.recipe as Recipe), trust: 'saved' as const} : await suggest(bytes), recipe: Recipe = {corners: s.corners?.flat() ?? null, turn: s.turn as Recipe['turn'], clear: s.clear as Recipe['clear']};
      return {key, before, full, ratio: from.width / from.height, recipe, trust: s.trust as Scanned['trust'], after: recipe.corners || recipe.turn || recipe.clear ? inline(await look(bytes, pairs(recipe), 300)) : ''};
    } catch {return broken;}
  }))};
}
/** A larger look while the teacher moves the corners. Nothing is stored. */
export async function tryOut(host: BookHost, body: Data) {
  const {art} = await one(host, body.key), recipe = recipeOf(body.recipe);
  return {after: inline(await look(await read(source(art).displayPath), pairs(recipe), 900))};
}

async function change(scope: Scope, key: string, next: (art: Data) => {patch: Data; bytes: number; drop: string[]}) {
  const quotaRef = db().doc(`exhibitionStorage/${scope.ownerUid}`), roomRef = db().doc('exhibitions/' + key.split(':')[0]), ref = refOf(key);
  return db().runTransaction(async tx => {
    // The same order as the exhibition's own writes: quota, room, artwork.
    const quota = (await tx.get(quotaRef)).data(), room = await tx.get(roomRef), art = (await tx.get(ref)).data();
    if (!scope.room(room.data()) || !scope.work(art)) throw new ApiError(409, '작품이 바뀌었어요. 다시 살펴봐 주세요.');
    const {patch, bytes, drop} = next(art!), old = Number(art!.tidy?.bytes) || 0;
    const freed = {usedBytes: Math.max(0, (quota?.usedBytes ?? 0) - old), reservedBytes: quota?.reservedBytes ?? 0, limitBytes: exhibitionStorageLimit(process.env.EXHIBITION_STORAGE_LIMIT_BYTES)};
    // Putting a picture back only frees space, so a full store must never stand in its way.
    tx.set(quotaRef, {...(bytes ? settleExhibitionBytes(freed, 0, bytes) : freed), updatedAt: now()});
    tx.update(ref, {tidyPending: FieldValue.delete(), tidyCheck: FieldValue.delete(), ...patch, storedBytes: Math.max(0, (Number(art!.storedBytes) || 0) - old + bytes)});
    tx.update(roomRef, {updatedAt: now()});
    return drop;
  });
}
const remove = (paths: string[]) => Promise.allSettled(paths.map(path => bucket().file(path).delete({ignoreNotFound: true})));

async function applyOne(scope: Scope, key: string, art: Data, recipe: Recipe, marks: Data = {}): Promise<string> {
  const from = source(art), made = await finish(await read(from.displayPath), pairs(recipe)), folder = from.displayPath.split('/').slice(0, 3).join('/'), mark = randomBytes(6).toString('hex');
  const displayPath = `${folder}/tidy-${mark}.webp`, thumbnailPath = `${folder}/tidy-${mark}-small.webp`, options = {resumable: false, metadata: {contentType: 'image/webp', cacheControl: FILE_CACHE_CONTROL}};
  try {
    await Promise.all([bucket().file(displayPath).save(made.display, options), bucket().file(thumbnailPath).save(made.thumbnail, options)]);
    const drop = await change(scope, key, fresh => {
      if (source(fresh).displayPath !== from.displayPath) throw new ApiError(409, '그 사이 사진이 바뀌었어요. 다시 살펴봐 주세요.');
      const bytes = made.display.length + made.thumbnail.length;
      return {patch: {displayPath, thumbnailPath, width: made.width, height: made.height, tidy: {recipe, original: from, bytes, at: now()}, ...marks}, bytes, drop: fresh.tidy ? [fresh.displayPath, fresh.thumbnailPath] : []};
    });
    await remove(drop);
  } catch (error) {await remove([displayPath, thumbnailPath]); throw error;}
  return inline(await look(made.thumbnail, {...PLAIN}, 300));
}
const each = async <T extends {key: string}>(list: T[], run: (item: T) => Promise<string | void>): Promise<{items: Outcome[]}> => ({items: await Promise.all(list.map(async item => {
  try {const after = await run(item); return {key: item.key, ok: true, ...(after ? {after} : {})};}
  catch (error) {
    if (!(error instanceof ApiError)) console.error('[photo-tidy]', error instanceof Error ? error.message : 'unknown');
    return {key: item.key, ok: false, message: error instanceof ApiError ? error.message : '이 사진은 다듬지 못했어요.'};
  }
}))});
const gone = () => new ApiError(404, '작품을 찾을 수 없어요.');

export async function apply(host: BookHost, body: Data) {
  const list = Array.isArray(body.items) ? body.items as Data[] : [], keys = keysOf(list.map(i => i?.key), APPLY_BATCH), recipes = list.map(i => recipeOf(i.recipe)), found = await artworks(host, keys);
  return each(found.map((f, n) => ({...f, recipe: recipes[n]})), async ({key, art, recipe}) => {
    if (!art) throw gone();
    if (!recipe.corners && !recipe.turn && !recipe.clear) return art.tidy ? restoreOne(host, key) : undefined;
    return applyOne(byTeacher(host), key, art, recipe);
  });
}
async function restoreOne(host: BookHost, key: string) {
  const drop = await change(backByTeacher(host), key, art => {
    if (!art.tidy) return {patch: {}, bytes: 0, drop: []};
    const keep = new Set([art.tidy.original.displayPath, art.tidy.original.thumbnailPath]);
    return {patch: {...art.tidy.original, tidy: FieldValue.delete()}, bytes: 0, drop: artworkPictures(art as {displayPath?: string}).filter(p => !keep.has(p))};
  });
  await remove(drop);
}
export async function restore(host: BookHost, body: Data) {
  const found = await artworks(host, keysOf(body.keys, RESTORE_BATCH), backByTeacher(host));
  return each(found, async ({key, art}) => {if (!art) throw gone(); await restoreOne(host, key);});
}

/** Right after an upload. `uploadId` names the picture that was waiting, so a photo replaced meanwhile is left alone. */
const waiting = (uploadId: string) => (a: Data | undefined) => picture(a) && a!.tidyPending === uploadId;
export async function tidyArtwork(exhibitionId: string, artworkId: string, uploadId: string) {
  const key = `${exhibitionId}:${artworkId}`, [room, doc] = await Promise.all([db().doc('exhibitions/' + exhibitionId).get(), refOf(key).get()]), art = doc.data(), ownerUid = String(room.data()?.ownerUid || '');
  if (!ownerUid || !waiting(uploadId)(art)) return;
  const found = await suggestAlone(await read(source(art!).displayPath)), recipe = recipeOf({...found, corners: found.corners?.flat() ?? null});
  // A sheet was seen but not for certain: it is left uncut, and the teacher is told that a look is worth it.
  const marks = found.trust === 'check' ? {tidyCheck: true} : {};
  if (!changes(recipe)) return forgetArtwork(exhibitionId, artworkId, uploadId, marks);
  try {await applyOne({ownerUid, room: r => !!r && r.ownerUid === ownerUid, work: waiting(uploadId)}, key, art!, recipe, marks);}
  // A full store or a photo that changed meanwhile: trying again would end the same way, and the photo stays as uploaded.
  catch (error) {if (!(error instanceof ApiError)) throw error; await forgetArtwork(exhibitionId, artworkId, uploadId);}
}
/** Takes the "being tidied" mark off and leaves the picture as it is. */
export async function forgetArtwork(exhibitionId: string, artworkId: string, uploadId: string, marks: Data = {}) {
  const ref = refOf(`${exhibitionId}:${artworkId}`), roomRef = db().doc('exhibitions/' + exhibitionId);
  await db().runTransaction(async tx => {
    const [room, art] = await Promise.all([tx.get(roomRef), tx.get(ref)]);
    if (art.data()?.tidyPending !== uploadId) return;
    tx.update(ref, {tidyPending: FieldValue.delete(), ...marks});
    // An open screen asks only whether the room changed, and it is waiting for this.
    if (room.exists) tx.update(roomRef, {updatedAt: now()});
  });
}
