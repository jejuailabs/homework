import 'server-only';
import {createHash} from 'node:crypto';
import {NextResponse, after} from 'next/server';
import sharp from 'sharp';
import {db} from '@/lib/server/admin';
import {readArtworkAuthors} from '@/lib/server/ai';
import {assertOrigin, requireTeacher, type Context} from '@/lib/server/auth';
import {hangStoredImage, storedImageUploadId, studentsWithWork} from '@/lib/server/exhibitions';
import {EXHIBITION_PIXEL_LIMIT, exhibitionTheme} from '@/lib/server/exhibition-policy';
import {exhibitionRoomValue} from '@/lib/server/homework-sync';
import {ApiError, canManageClass} from '@/lib/server/policy';
import {artworkToday} from '@/lib/exhibition-metadata';
import {attachedPhotos, attachmentBytes} from '@/modules/attachments/server';
import {sniff} from '@/modules/attachments/policy';
import {
  HANG_AT_ONCE, HANG_STEP, HangError, NAMES_STEP, ROOM_MAX, hangIds, hangItems, hangKey, hangRoom, hangState, pendingItems, planItems, settleHang,
  type HangItem, type HangJob, type HangPlan, type HangResult, type HangRoom, type HangState, type HangStudent,
} from './policy';

/**
 * Hangs photos a teacher gave Berry in an exhibition room. The photos are already in the teacher's own storage, so the
 * browser sends only ids; each picture then goes through the exhibition's own save (hangStoredImage). A batch is a small
 * job record: a few photos per request, so 30 photos never outlast one request and a closed window goes on later.
 * Originals stay in the teacher's 자료함 whatever happens to the room.
 */
type Data = Record<string, any>;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const jobs = (uid: string) => db().collection('teacherAttachments').doc(uid).collection('hangs');
/** Finished batches are only bookkeeping; unfinished ones wait a week for the teacher to go on. */
const KEEP_MS = 7 * 24 * 60 * 60_000;
/** Berry's own save (no panel driving it) must answer within the 30 seconds the approve call waits. */
const RUN_MS = 16_000, REST_MS = 32_000, QUIET_MS = 60_000;

type Room = HangPlan['room'];
async function teacherClass(ctx: Context, classId: string) {
  const data = (await db().doc(`classes/${classId}`).get()).data();
  if (!data || !canManageClass(ctx.role, ctx.uid, data.ownerUid)) throw new ApiError(404, '이 학급을 찾을 수 없어요.', 'NOT_FOUND');
  return data;
}
async function teacherRoom(ctx: Context, room: HangRoom): Promise<Room> {
  if (!('id' in room)) return {id: null, title: room.title, className: String((await teacherClass(ctx, room.classId)).name ?? ''), classId: room.classId, works: 0, hidden: false};
  const data = (await db().doc(`exhibitions/${room.id}`).get()).data();
  if (!data || data.ownerUid !== ctx.uid) throw new ApiError(404, '이 전시실을 찾을 수 없어요.', 'NOT_FOUND');
  return {id: room.id, title: String(data.title ?? ''), className: String(data.className ?? ''), classId: String(data.classId), works: Number(data.artworkCount) || 0, hidden: data.status === 'draft'};
}
async function rosterOf(classId: string): Promise<HangStudent[]> {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'disabled').get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? '')})).sort((a, b) => a.number - b.number);
}
async function photosOf(uid: string, ids: string[]) {
  const photos = await attachedPhotos(uid, ids);
  if (photos.some(photo => photo.kind !== 'image')) throw new ApiError(400, '사진(JPG·PNG·WebP)만 전시실에 걸 수 있어요.', 'NOT_A_PHOTO');
  return photos;
}

/** Everything the confirm card shows, worked out before the teacher touches anything. Nothing is saved. */
export async function hangPlan(ctx: Context, where: unknown, attachmentIds: unknown): Promise<HangPlan> {
  const asked = hangRoom(where), ids = hangIds(attachmentIds), room = await teacherRoom(ctx, asked), [photos, students] = await Promise.all([photosOf(ctx.uid, ids), rosterOf(room.classId)]);
  const uploads = new Map(photos.map(photo => [photo.id, room.id ? storedImageUploadId(ctx.uid, room.id, photo.id) : '']));
  const [staged, busy] = room.id ? await Promise.all([db().getAll(...photos.map(photo => db().doc(`exhibitionUploads/${uploads.get(photo.id)}`))), studentsWithWork(room.id, new Set(uploads.values()))]) : [[], new Set<string>()];
  const hung = new Set(staged.filter(doc => doc.data()?.status === 'submitted').map(doc => doc.id)), today = artworkToday();
  return {
    room, today, ai: !!process.env.OPENAI_API_KEY?.trim(), students: students.map(student => ({...student, hasWork: busy.has(student.id)})),
    items: planItems(photos.map(photo => ({id: photo.id, name: photo.name, takenOn: photo.takenOn, hung: hung.has(uploads.get(photo.id)!)})), students, room, today),
  };
}

/** A 1024px copy small enough for the name reader; the same size the exhibition screen sends. */
async function readable(uid: string, id: string) {
  const {bytes} = await attachmentBytes(uid, id), image = sharp(bytes, {limitInputPixels: EXHIBITION_PIXEL_LIMIT, animated: false}).rotate().flatten({background: '#fff'}).resize({width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true});
  for (const quality of [60, 45, 30]) {
    const url = `data:image/jpeg;base64,${(await image.clone().jpeg({quality}).toBuffer()).toString('base64')}`;
    if (url.length <= 160_000) return url;
  }
  return null;
}
/** Names written on the pictures. A photo that cannot be opened is left out, never an error for the rest. */
async function names(ctx: Context, input: Data) {
  const ids = hangIds(input.attachment_ids, NAMES_STEP), room = await teacherRoom(ctx, hangRoom(input.room));
  await photosOf(ctx.uid, ids);
  const images = await Promise.all(ids.map(id => readable(ctx.uid, id).catch(() => null))), seen = ids.map((id, index) => ({id, image: images[index]})).filter((row): row is {id: string; image: string} => !!row.image);
  if (!seen.length) return {names: {}};
  const read = await readArtworkAuthors(ctx.uid, seen.map(row => row.image), room.classId);
  return {names: Object.fromEntries(seen.map((row, index) => [row.id, read[index]]).filter(([, name]) => name))};
}

/** Records the confirmed batch, opening the new room with it. The same key always means the same batch. */
async function start(ctx: Context, input: Data): Promise<{key: string; job: HangJob; fresh: boolean}> {
  const key = hangKey(input.key), ref = jobs(ctx.uid).doc(key), before = (await ref.get()).data() as HangJob | undefined;
  if (before) return {key, job: before, fresh: false};
  const asked = hangRoom(input.room), room = await teacherRoom(ctx, asked), listed = hangItems(input.items, artworkToday());
  const [, students] = await Promise.all([photosOf(ctx.uid, listed.map(item => item.attachmentId)), rosterOf(room.classId)]), known = new Set(students.map(student => student.id));
  if (room.works + listed.length > ROOM_MAX) throw new ApiError(409, `전시 한 곳에는 작품 ${ROOM_MAX}점까지 담을 수 있어요. 지금 ${room.works}점이 걸려 있어요.`, 'ARTWORK_LIMIT');
  // A pupil taken off the roster meanwhile: the photo still hangs, under the written name.
  const items = listed.map(item => item.studentId && !known.has(item.studentId) ? {...item, studentId: '', replace: false} : item);
  const roomId = room.id ?? `hang_${hash(`${ctx.uid}:${key}`).slice(0, 28)}`, stamp = now();
  const job: HangJob = {room: {id: roomId, title: room.title, className: room.className, classId: room.classId}, items, done: [], failed: [], tries: {}, blocked: null, createdAt: stamp, updatedAt: stamp};
  const cls = room.id ? null : await teacherClass(ctx, room.classId);
  const result = await db().runTransaction(async tx => {
    const again = (await tx.get(ref)).data() as HangJob | undefined;
    if (again) return {job: again, fresh: false};
    if (cls && !('id' in asked)) tx.create(db().doc(`exhibitions/${roomId}`), exhibitionRoomValue({title: asked.title, description: '', classId: room.classId, cls, ownerUid: ctx.uid, ...(asked.theme ? {theme: exhibitionTheme(asked.theme)} : {})}));
    tx.create(ref, job);
    return {job, fresh: true};
  });
  await prune(ctx.uid).catch(() => {});
  return {key, ...result};
}
async function prune(uid: string) {
  const old = await jobs(uid).where('updatedAt', '<', new Date(Date.now() - KEEP_MS).toISOString()).limit(50).get();
  await Promise.all(old.docs.map(doc => doc.ref.delete()));
}

const TYPES: Partial<Record<ReturnType<typeof sniff>, string>> = {jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp'};
/** Nothing else in the batch can hang either until the teacher does something about it. */
const BLOCKING = new Set(['ARTWORK_LIMIT', 'STORAGE_QUOTA', 'PLAN_STORAGE_FULL', 'NOT_FOUND', 'FORBIDDEN']);
const PASSING = new Set(['UPLOAD_PROCESSING', 'UPLOAD_EXPIRED', 'UPLOAD_INCOMPLETE', 'UPLOAD_USED']);
async function hangOne(ctx: Context, job: HangJob, item: HangItem): Promise<HangResult> {
  const attachmentId = item.attachmentId;
  try {
    // A photo removed meanwhile is this photo's own trouble; the others still hang.
    const photo = await attachmentBytes(ctx.uid, attachmentId).catch(error => {if (error instanceof ApiError || (error as {code?: unknown}).code === 404) return null; throw error;});
    if (!photo) return {attachmentId, ok: false, retry: false, reason: '사진 원본을 찾을 수 없어요. 다시 붙여 주세요.'};
    const {name, bytes} = photo, contentType = TYPES[sniff(bytes)];
    if (!contentType) return {attachmentId, ok: false, retry: false, reason: '사진을 읽을 수 없어요. JPG·PNG·WebP로 다시 올려 주세요.'};
    // A pupil's own work is replaced only when the teacher chose that; otherwise the photo hangs beside it by name.
    const busy = item.studentId && !item.replace && (await studentsWithWork(job.room.id, new Set([storedImageUploadId(ctx.uid, job.room.id, attachmentId)]))).has(item.studentId);
    await hangStoredImage(ctx, job.room.id, {id: attachmentId, bytes, contentType, fileName: name}, {title: item.title, artistName: item.artistName, studentId: busy ? '' : item.studentId, artworkDate: item.artworkDate});
    return {attachmentId, ok: true};
  } catch (error) {
    const known = error instanceof ApiError ? error : null, code = known?.code ?? '';
    if (known && BLOCKING.has(code)) return {attachmentId, ok: false, block: true, reason: code === 'PLAN_STORAGE_FULL' ? '저장 공간이 가득 찼어요. 공간을 비운 뒤 다시 시도해 주세요.' : known.message};
    if (!known) console.error('Hanging a photo failed', (error as {code?: string | number}).code ?? (error as Error).message);
    return {attachmentId, ok: false, retry: !known || PASSING.has(code) || known.status >= 500, reason: known?.message ?? '사진을 걸지 못했어요. 잠시 뒤 다시 시도해 주세요.'};
  }
}
/** One short round: up to `limit` waiting photos, a few side by side. */
async function step(ctx: Context, key: string, limit = HANG_STEP): Promise<HangJob> {
  const ref = jobs(ctx.uid).doc(key), job = (await ref.get()).data() as HangJob | undefined;
  if (!job) throw new ApiError(404, '이어서 걸 사진을 찾을 수 없어요.', 'NOT_FOUND');
  const queue = pendingItems(job).slice(0, limit), results: HangResult[] = [];
  const worker = async () => {for (let item = queue.shift(); item; item = queue.shift()) {const result = await hangOne(ctx, job, item); results.push(result); if ('block' in result) queue.length = 0;}};
  await Promise.all(Array.from({length: HANG_AT_ONCE}, worker));
  return db().runTransaction(async tx => {
    const fresh = (await tx.get(ref)).data() as HangJob | undefined;
    if (!fresh) throw new ApiError(404, '이어서 걸 사진을 찾을 수 없어요.', 'NOT_FOUND');
    const next = {...settleHang(fresh, results), updatedAt: now()};
    tx.update(ref, next);
    return {...fresh, ...next};
  });
}
/** Saves without a panel to drive it (Berry's phone app): as much as fits now, the rest right after the answer. */
async function runOut(ctx: Context, key: string, job: HangJob, budget: number) {
  const until = Date.now() + budget;
  let current = job;
  while (pendingItems(current).length && !current.blocked && Date.now() < until) current = await step(ctx, key, HANG_AT_ONCE);
  return current;
}
/** The rows Berry's save reports: hung or still going counts, a photo that cannot hang is named by its reason. */
const outcome = (state: HangState) => ({...state, results: [...Array.from({length: state.blocked ? state.done : state.done + state.left}, () => ({ok: true})), ...state.failed.map(row => ({ok: false, code: row.reason})), ...(state.blocked ? [{ok: false, code: state.blocked}] : [])]});

async function change(ctx: Context, key: string, action: string) {
  const ref = jobs(ctx.uid).doc(key);
  if (action === 'drop') {await ref.delete(); return {dropped: true};}
  // retry: photos that failed (or a full room since emptied) get a fresh start.
  await db().runTransaction(async tx => {const job = (await tx.get(ref)).data(); if (job) tx.update(ref, {failed: [], tries: {}, blocked: null, updatedAt: now()});});
  return hangState(key, await step(ctx, key));
}
/** Batches left unfinished (a closed window), newest first. */
async function unfinished(uid: string) {
  const snap = await jobs(uid).orderBy('updatedAt', 'desc').limit(20).get(), still = new Date(Date.now() - QUIET_MS).toISOString();
  // One that moved a moment ago is still being hung, in another window or after the phone app's save.
  return snap.docs.filter(doc => String(doc.data().updatedAt) < still).map(doc => hangState(doc.id, doc.data() as HangJob)).filter(state => state.left > 0);
}

async function body(request: Request): Promise<Data> {
  const raw = await request.text();
  if (raw.length > 60_000) throw new ApiError(413, '내용이 너무 커요.');
  try {const data = JSON.parse(raw || '{}'); if (data && typeof data === 'object' && !Array.isArray(data)) return data;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}
/**
 * GET  /                 batches left unfinished
 * POST /plan  {room, attachment_ids}          what the confirm card shows
 * POST /names {room, attachment_ids(≤10)}     names written on the pictures
 * POST /      {key, room, items, run?}        records the batch (and hangs it, with run)
 * POST /{key}/step | retry | drop
 */
export async function handleExhibitionHang(request: Request, segments: string[]) {
  try {
    if (request.method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request), [head, action] = segments;
    if (request.method === 'GET' && !head) return json({hangs: await unfinished(ctx.uid)});
    if (request.method === 'POST' && head === 'plan' && !action) {const input = await body(request); return json(await hangPlan(ctx, input.room, input.attachment_ids));}
    if (request.method === 'POST' && head === 'names' && !action) return json(await names(ctx, await body(request)));
    if (request.method === 'POST' && !head) {
      const input = await body(request), {key, job, fresh} = await start(ctx, input);
      if (input.run !== true) return json(hangState(key, job), fresh ? 201 : 200);
      // The panel already recorded this batch and is hanging it, with the teacher's corrections.
      if (!fresh) return json(outcome(hangState(key, job)));
      const current = await runOut(ctx, key, job, RUN_MS);
      if (pendingItems(current).length && !current.blocked) after(() => runOut(ctx, key, current, REST_MS).then(() => undefined, () => console.error('Hanging the rest failed')));
      return json(outcome(hangState(key, current)), 201);
    }
    if (request.method === 'POST' && head && action === 'step') return json(hangState(head, await step(ctx, hangKey(head))));
    if (request.method === 'POST' && head && (action === 'retry' || action === 'drop')) return json(await change(ctx, hangKey(head), action));
    throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
  } catch (error) {
    if (error instanceof HangError) return json({error: error.message, code: 'INVALID'}, 400);
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('Exhibition hang failed', (error as {code?: string}).code ?? 'INTERNAL');
    return json({error: '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
