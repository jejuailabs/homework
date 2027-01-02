import 'server-only';
import {randomBytes} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import {bucket, db} from '@/lib/server/admin';
import {ApiError} from '@/lib/server/policy';
import {FILE_CACHE_CONTROL} from '@/lib/storage-cache';
import {changes, tidyable, type Recipe} from './policy';
import {finishFile, suggestAlone} from './render.mjs';

/**
 * Homework photos. Both files are kept for as long as the homework is: the photo as it was handed in (`tidy.original`)
 * and the tidied one (`tidy.file`). The entry's own `path` and `thumbnailPath` name the one that is shown, so every
 * screen, download and copy follows it. Neither file is removed on a change, because linked boards and books point at them.
 * The entry lives twice, inside the submission and in `uploads/{id}` (storage figures, ZIP, clean-up); both change together.
 */
type Data = Record<string, any>;
type File = {path: string; size: number; thumbnailPath: string | null; thumbnailSize: number | null};
/** `off`: the teacher put the handed-in photo back; the tidied one waits in case it is wanted again. */
export type FileTidy = {recipe: Recipe; at: string; original: File; file: File; off?: true};
const now = () => new Date().toISOString();
const fileOf = (item: Data): File => ({path: String(item.path), size: Number(item.size) || 0, thumbnailPath: item.thumbnailPath || null, thumbnailSize: Number(item.thumbnailSize) || null});
const kept = (file: File) => file.size + (file.thumbnailSize ?? 0);

/** Shows `next` instead of `from` in both places. `tidy` null only takes the "being tidied" mark off. False when the photo is gone or already changed. */
async function show(submissionId: string, uploadId: string, from: string, tidy: FileTidy | null) {
  const ref = db().doc(`submissions/${submissionId}`), manifestRef = db().doc(`uploads/${uploadId}`);
  return db().runTransaction(async tx => {
    const [submission, manifest] = await Promise.all([tx.get(ref), tx.get(manifestRef)]), uploads: Data[] = submission.data()?.uploads ?? [], item = uploads.find(upload => upload.id === uploadId);
    if (!item || item.path !== from || submission.data()?.filesRemoved) return false;
    const {tidying: _mark, ...same} = item, put = (entry: Data) => tx.update(ref, {uploads: uploads.map(upload => upload === item ? entry : upload)});
    if (!tidy) {put(same); return true;}
    // Taken away by the student meanwhile.
    if (manifest.data()?.status !== 'submitted') return false;
    const {thumbnailPath: _path, thumbnailSize: _size, ...rest} = same, next = tidy.off ? tidy.original : tidy.file;
    // photoAt tells the linked rooms that this photo changed although the homework itself did not.
    put({...rest, path: next.path, size: next.size, ...(next.thumbnailPath ? {thumbnailPath: next.thumbnailPath, thumbnailSize: next.thumbnailSize} : {}), tidy, photoAt: now()});
    tx.update(manifestRef, {path: next.path, size: next.size, thumbnailPath: next.thumbnailPath ?? FieldValue.delete(), thumbnailSize: next.thumbnailSize ?? FieldValue.delete(), tidy, storedBytes: kept(tidy.original) + kept(tidy.file)});
    return true;
  });
}
/** Tidies one photo from the file that was handed in. 'same' means there was nothing to change. */
export async function tidyFile(submissionId: string, item: Data): Promise<'tidied' | 'same' | 'gone'> {
  const original = fileOf(item), [bytes] = await bucket().file(original.path).download(), found = await suggestAlone(bytes);
  const recipe: Recipe = {corners: found.corners?.flat().map((n: number) => Math.round(n * 1e5) / 1e5) ?? null, turn: 0, clear: found.clear as Recipe['clear']};
  if (!changes(recipe)) return await show(submissionId, item.id, original.path, null) ? 'same' : 'gone';
  const made = await finishFile(bytes, found, item.contentType), base = `${original.path.split('/').slice(0, 3).join('/')}/tidy-${randomBytes(6).toString('hex')}`;
  const file: File = {path: base, size: made.file.length, thumbnailPath: `${base}-small.jpg`, thumbnailSize: made.thumbnail.length};
  const save = (path: string, data: Buffer, contentType: string) => bucket().file(path).save(data, {resumable: false, metadata: {contentType, cacheControl: FILE_CACHE_CONTROL}});
  let done = false;
  try {
    await Promise.all([save(file.path, made.file, String(item.contentType)), save(file.thumbnailPath!, made.thumbnail, 'image/jpeg')]);
    done = await show(submissionId, item.id, original.path, {recipe, at: now(), original, file});
  } finally {
    // Never shown to anybody, so nothing points at these two.
    if (!done) await Promise.allSettled([file.path, file.thumbnailPath!].map(path => bucket().file(path).delete({ignoreNotFound: true})));
  }
  return done ? 'tidied' : 'gone';
}
/** Every photo of one submission that is waiting. A photo that cannot be read keeps its mark, so the clean-up run tries again. */
export async function tidySubmission(submissionId: string) {
  const uploads: Data[] = (await db().doc(`submissions/${submissionId}`).get()).data()?.uploads ?? []; let failed = 0;
  for (const item of uploads) if (item.tidying && !item.tidy) await tidyFile(submissionId, item).catch(error => {failed++; console.error('[photo-tidy] homework photo', (error as Error)?.message ?? 'unknown');});
  if (failed) throw new Error(`${failed} homework photos not tidied`);
}
/** Gives up on what is still waiting: the photos stay exactly as they were handed in. */
export async function forgetSubmission(submissionId: string) {
  const ref = db().doc(`submissions/${submissionId}`);
  await db().runTransaction(async tx => {
    const uploads: Data[] = (await tx.get(ref)).data()?.uploads ?? [];
    if (uploads.some(item => item.tidying)) tx.update(ref, {uploads: uploads.map(({tidying: _mark, ...item}) => item)});
  });
}

/** The teacher's own button: show the handed-in photo again, or tidy this photo now. Permission is checked by the caller. */
export async function teacherPhoto(submissionId: string, uploadId: string, action: unknown) {
  const submission = (await db().doc(`submissions/${submissionId}`).get()).data(), item: Data | undefined = submission?.uploads?.find((upload: Data) => upload.id === uploadId), tidy: FileTidy | undefined = item?.tidy;
  if (!item || submission?.filesRemoved) throw new ApiError(404, '사진을 찾을 수 없어요. 새로 불러와 주세요.', 'NOT_FOUND');
  if (action !== 'original' && action !== 'tidy') throw new ApiError(400, '요청을 확인해 주세요.');
  if (action === 'original' ? !tidy || tidy.off : tidy && !tidy.off) return;
  if (tidy) {
    const {off: _off, ...shown} = tidy;
    if (!await show(submissionId, uploadId, item.path, action === 'original' ? {...shown, off: true} : shown)) throw new ApiError(409, '그 사이 숙제가 바뀌었어요. 새로 불러와 주세요.', 'STALE_ATTEMPT');
    return;
  }
  if (!tidyable(item.contentType)) throw new ApiError(400, '이 파일은 다듬을 수 없어요. JPG, PNG, WebP 사진만 다듬어요.', 'TIDY_TYPE');
  const result = await tidyFile(submissionId, item);
  if (result === 'gone') throw new ApiError(409, '그 사이 숙제가 바뀌었어요. 새로 불러와 주세요.', 'STALE_ATTEMPT');
  if (result === 'same') throw new ApiError(409, '다듬을 곳을 찾지 못했어요. 종이 끝이 책상과 뚜렷이 구분되어야 해요.', 'TIDY_NOTHING');
}
