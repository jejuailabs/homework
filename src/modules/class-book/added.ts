import 'server-only';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {bucket, db} from '@/lib/server/admin';
import {EXHIBITION_PIXEL_LIMIT, exhibitionStorageLimit, exhibitionUploadPolicy, settleExhibitionBytes} from '@/lib/server/exhibition-policy';
import {ApiError, id} from '@/lib/server/policy';
import {assertTeacherStorage} from '@/lib/server/teacher-storage';
import {createUploadTransfer} from '@/lib/server/upload-transfer';
import {artworkToday, validArtworkDate} from '@/lib/exhibition-metadata';
import {FILE_CACHE_CONTROL} from '@/lib/storage-cache';
import type {BookHost, Gathered} from '../class-artbook/source';
import {ADD_BATCH, ADD_LIMIT} from './policy';
import type {AddFile, AddSlot} from './types';

/**
 * Pictures a teacher adds to the class book itself. They never hang in an exhibition: classBookAdded/{id} and
 * book-added/{uid}/{id}/. The browser sends each file straight to storage; `finishAdded` then draws the two copies.
 */
type Row = {ownerUid: string; classId: string; topicId: string; title: string; date: string; studentId: string; status: 'pending' | 'ready'; contentType: string; size: number; createdAt: string; displayPath?: string; thumbnailPath?: string; width?: number; height?: number; bytes?: number};
const rows = () => db().collection('classBookAdded'), now = () => new Date().toISOString(), DAY = 86_400_000;
const folder = (uid: string, key: string) => `book-added/${uid}/${key}/`;
const FILES = ['original', 'display.webp', 'thumbnail.webp'];
const removeFiles = (uid: string, key: string) => Promise.all(FILES.map(name => bucket().file(folder(uid, key) + name).delete({ignoreNotFound: true})));
export const isAdded = (i: {origin?: string; ref?: string}) => !!i.ref?.startsWith('classBookAdded/');
const mine = async (host: BookHost) => (await rows().where('classId', '==', host.classId).get()).docs.map(d => ({key: d.id, row: d.data() as Row})).filter(d => d.row.ownerUid === host.ctx.uid);
async function roster(host: BookHost) {
  const docs = (await db().collection(`classes/${host.classId}/students`).limit(300).get()).docs;
  return new Map(docs.filter(s => !s.data().disabled).map(s => [s.id, {name: String(s.data().name || ''), number: Number(s.data().number) || 0}]));
}

/** The same shape as an exhibition work, so the book is laid out in one way. */
export async function addedItems(host: BookHost): Promise<Gathered[]> {
  const list = (await mine(host)).filter(d => d.row.status === 'ready');
  if (!list.length) return [];
  const students = await roster(host);
  return list.filter(({row}) => !row.studentId || students.has(row.studentId)).map(({key, row}) => {
    const child = students.get(row.studentId);
    return {key: 'add:' + key, roomId: row.topicId, artworkId: key, roomTitle: row.title, title: row.title, description: '', feedback: '', date: row.date, studentId: row.studentId, studentName: child?.name ?? '', studentNumber: child?.number ?? 0, artistName: '',
      sourcePath: row.displayPath!, thumbnailPath: row.thumbnailPath!, version: row.createdAt, width: row.width || 1, height: row.height || 1, origin: 'exhibition' as const, ref: 'classBookAdded/' + key};
  });
}
/** True when a picture in a finished book has since been deleted. */
export async function addedStale(host: BookHost, sources: {artworkId: string; sourcePath: string}[]) {
  if (!sources.length) return false;
  const kept = new Map((await mine(host)).map(d => [d.key, d.row.displayPath]));
  return sources.some(s => kept.get(s.artworkId) !== s.sourcePath);
}

/** Makes room for up to ADD_BATCH files of one title and hands out their upload addresses. */
export async function addFiles(host: BookHost, body: Record<string, unknown>, origin: string): Promise<{slots: AddSlot[]}> {
  const topicId = id(body.topicId, '추가 묶음'), title = typeof body.title === 'string' ? body.title.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '', date = body.date || artworkToday(), files = body.files as AddFile[];
  if (!title || title.length > 60) throw new ApiError(400, '제목을 60자 이내로 써 주세요.');
  if (typeof date !== 'string' || !validArtworkDate(date)) throw new ApiError(400, '날짜를 확인해 주세요.');
  if (!Array.isArray(files) || !files.length || files.length > ADD_BATCH) throw new ApiError(400, `사진은 한 번에 ${ADD_BATCH}장까지 보낼 수 있어요.`);
  const [have, students] = await Promise.all([mine(host), roster(host)]);
  // An upload that never arrived leaves nothing behind after a day.
  await Promise.all(have.filter(d => d.row.status === 'pending' && Date.parse(d.row.createdAt) < Date.now() - DAY).map(async d => {await removeFiles(host.ctx.uid, d.key); await rows().doc(d.key).delete();})).catch(() => console.error('[class-book:added] cleanup deferred'));
  if (have.length + files.length > ADD_LIMIT) throw new ApiError(409, `직접 추가한 사진은 한 반에 ${ADD_LIMIT}장까지 둘 수 있어요.`);
  const checked = files.map(f => {
    const {contentType, size} = exhibitionUploadPolicy(f?.type, f?.size), studentId = f.studentId || '';
    if (studentId && !students.has(studentId)) throw new ApiError(400, '이 학급의 아이를 골라 주세요.');
    return {contentType, size, studentId};
  });
  await assertTeacherStorage(host.ctx.uid, checked.reduce((n, f) => n + f.size, 0));
  return {slots: await Promise.all(checked.map(async f => {
    const key = randomUUID(), row: Row = {ownerUid: host.ctx.uid, classId: host.classId, topicId, title, date, studentId: f.studentId, status: 'pending', contentType: f.contentType, size: f.size, createdAt: now()};
    await rows().doc(key).create(row);
    return {id: key, ...await createUploadTransfer(folder(host.ctx.uid, key) + 'original', f.contentType, f.size, origin)};
  }))};
}
async function load(host: BookHost, key: string) {
  const row = (await rows().doc(id(key)).get()).data() as Row | undefined;
  if (!row || row.ownerUid !== host.ctx.uid || row.classId !== host.classId) throw new ApiError(404, '추가한 사진을 찾을 수 없어요.');
  return row;
}
/** Gives the teacher's storage back or takes it, together with the record. */
async function settle(host: BookHost, key: string, bytes: number, write: (tx: FirebaseFirestore.Transaction, ref: FirebaseFirestore.DocumentReference) => void, from: Row['status']) {
  const quotaRef = db().doc(`exhibitionStorage/${host.ctx.uid}`), ref = rows().doc(key);
  return db().runTransaction(async tx => {
    const quota = (await tx.get(quotaRef)).data(), row = (await tx.get(ref)).data() as Row | undefined;
    if (row?.status !== from) return false;
    const usage = {usedBytes: quota?.usedBytes ?? 0, reservedBytes: quota?.reservedBytes ?? 0, limitBytes: exhibitionStorageLimit(process.env.EXHIBITION_STORAGE_LIMIT_BYTES)};
    tx.set(quotaRef, {...(bytes > 0 ? settleExhibitionBytes(usage, 0, bytes) : {...usage, usedBytes: Math.max(0, usage.usedBytes + bytes)}), updatedAt: now()});
    write(tx, ref); return true;
  });
}
export async function finishAdded(host: BookHost, key: string) {
  const row = await load(host, key);
  if (row.status === 'ready') return {ready: true};
  const at = folder(host.ctx.uid, key), [original] = await bucket().file(at + 'original').download().catch(() => {throw new ApiError(409, '사진이 아직 도착하지 않았어요. 다시 올려 주세요.');});
  if (original.length !== row.size) throw new ApiError(400, '사진이 끝까지 올라오지 않았어요. 다시 올려 주세요.');
  const picture = sharp(original, {limitInputPixels: EXHIBITION_PIXEL_LIMIT, animated: false}).rotate(), copy = (edge: number, quality: number) => picture.clone().resize({width: edge, height: edge, fit: 'inside', withoutEnlargement: true}).webp({quality}).toBuffer({resolveWithObject: true});
  // The same two sizes the exhibition keeps.
  const [display, thumbnail] = await Promise.all([copy(2000, 86), copy(480, 78)]).catch(() => {throw new ApiError(400, '읽을 수 없는 사진이에요. JPG, PNG, WebP 사진으로 올려 주세요.');});
  const options = {resumable: false, metadata: {contentType: 'image/webp', cacheControl: FILE_CACHE_CONTROL}}, bytes = original.length + display.data.length + thumbnail.data.length;
  await Promise.all([bucket().file(at + 'display.webp').save(display.data, options), bucket().file(at + 'thumbnail.webp').save(thumbnail.data, options)]);
  await settle(host, key, bytes, (tx, ref) => tx.update(ref, {status: 'ready', displayPath: at + 'display.webp', thumbnailPath: at + 'thumbnail.webp', width: display.info.width, height: display.info.height, bytes}), 'pending');
  return {ready: true};
}
export async function removeAdded(host: BookHost, key: string) {
  const row = await load(host, key);
  await settle(host, key, -(row.bytes || 0), (tx, ref) => tx.delete(ref), row.status);
  await removeFiles(host.ctx.uid, key).catch(() => console.error('[class-book:added] files left behind'));
  return {deleted: true};
}
