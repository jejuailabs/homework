import 'server-only';
import {createHash, randomUUID} from 'node:crypto';
import {Timestamp} from 'firebase-admin/firestore';
import {bucket, db} from './admin';
import {ApiError, canUseUpload, id, uploadPolicy} from './policy';
import type {AssignmentSubmissionType} from '../assignment-submission';
import {awaitUploadTransfer, createUploadTransfer, cancelUploadTransfer} from './upload-transfer';
import {assertAssignmentVisible} from './assignment-visibility-policy';
import {isR2UploadUrl} from '../upload-transfer';
import {logServerFailure} from '@/modules/failure-log/server';
import {extensionOf} from '@/modules/failure-log/policy';
import {autoTidyFor} from '@/modules/photo-tidy/access';
import {tidyable} from '@/modules/photo-tidy/policy';

export async function discardHomeworkUpload(uploadId: string, uid?: string, expiredOnly = false) {
  const ref = db().doc(`uploads/${id(uploadId)}`), token = randomUUID();
  const upload = await db().runTransaction(async tx => {
    const snapshot = await tx.get(ref), value = snapshot.data();
    if (!value) return null;
    if (uid && value.userUid !== uid) throw new ApiError(403, '본인의 전송만 정리할 수 있어요.', 'FORBIDDEN');
    if (value.status === 'submitted' || (expiredOnly && value.expiresAt.toMillis() > Date.now())) return null;
    if (!['pending', 'cleanup'].includes(value.status)) return null;
    tx.update(ref, {status: 'cleanup', cleanupToken: token}); return value;
  });
  if (!upload) return;
  await cancelUploadTransfer(upload.uploadUrl);
  if (upload.thumbnailPath) {await cancelUploadTransfer(upload.thumbnailUploadUrl).catch(() => {}); await bucket().file(upload.thumbnailPath).delete({ignoreNotFound: true});}
  await bucket().file(upload.path).delete({ignoreNotFound: true});
  await db().runTransaction(async tx => {const current = await tx.get(ref); if (current.data()?.cleanupToken === token) tx.delete(ref);});
}
export async function prepareHomeworkUpload(uid: string, data: {studentId: string; classId: string; assignmentId: string; fileName: string; contentType: string; size: number; thumbnailSize?: number; requestId?: unknown}, origin: string) {
  const uploadId = data.requestId ? createHash('sha256').update(`${uid}:${data.assignmentId}:${id(data.requestId)}`).digest('hex') : randomUUID();
  const ref = db().doc(`uploads/${uploadId}`), path = `uploads/${uid}/${uploadId}/file`;
  // The phone-made list preview: lists download ~30KB instead of the full photo.
  const thumbnailPath = data.thumbnailSize ? `uploads/${uid}/${uploadId}/thumb.jpg` : undefined;
  let previous = await db().runTransaction(async tx => {
    const [snapshot, task] = await Promise.all([tx.get(ref), tx.get(db().doc(`assignments/${data.assignmentId}`))]);
    if (!task.exists || task.data()?.classId !== data.classId || !task.data()?.targetStudentIds?.includes(data.studentId)) throw new ApiError(404, '배부된 과제를 찾을 수 없어요.', 'NOT_FOUND');
    assertAssignmentVisible(task.data());
    if (snapshot.exists) {
      const value = snapshot.data()!;
      if (value.userUid !== uid || value.size !== data.size || value.contentType !== data.contentType || value.fileName !== data.fileName || (value.thumbnailSize ?? null) !== (data.thumbnailSize ?? null)) throw new ApiError(409, '전송 정보가 바뀌었어요.', 'UPLOAD_MISMATCH');
      if (!['pending', 'submitted'].includes(value.status)) throw new ApiError(409, '파일을 정리 중이에요.', 'UPLOAD_PROCESSING');
      return value;
    }
    const {requestId: _requestId, thumbnailSize: _thumbnailSize, ...manifest} = data;
    tx.create(ref, {...manifest, ...(thumbnailPath ? {thumbnailPath, thumbnailSize: data.thumbnailSize} : {}), userUid: uid, path, status: 'pending', createdAt: new Date().toISOString(), expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000)}); return null;
  });
  previous = await awaitUploadTransfer(ref, previous);
  if (previous?.status === 'submitted') return {uploadId, path, alreadyUploaded: true, uploadUrl: '', uploadHeaders: {}};
  try {
    const transfer = previous?.uploadUrl ? {uploadUrl: previous.uploadUrl, uploadHeaders: {'Content-Type': data.contentType}} : await createUploadTransfer(path, data.contentType, data.size, origin, data.contentType.startsWith('video/') ? {store: 'firebase'} : {});
    const thumbnail = !thumbnailPath ? null : previous?.thumbnailUploadUrl ? {uploadUrl: previous.thumbnailUploadUrl as string, uploadHeaders: {'Content-Type': 'image/jpeg'}} : await createUploadTransfer(thumbnailPath, 'image/jpeg', data.thumbnailSize!, origin);
    // Both sessions are stored together so a concurrent retry never issues a second one.
    if (!previous?.uploadUrl) await ref.update({uploadUrl: transfer.uploadUrl, ...(thumbnail ? {thumbnailUploadUrl: thumbnail.uploadUrl} : {})});
    return {uploadId, path, ...transfer, alreadyUploaded: previous ? (await bucket().file(path).exists())[0] : false,
      ...(thumbnail && thumbnailPath ? {thumbnail: {...thumbnail, alreadyUploaded: previous ? (await bucket().file(thumbnailPath).exists())[0] : false}} : {})};
  } catch (error) {await discardHomeworkUpload(uploadId, uid); throw error;}
}
export async function cleanupHomeworkUploads() {
  const snapshots = await db().collection('uploads').where('status', 'in', ['pending', 'cleanup']).get();
  const expired = snapshots.docs.filter(doc => doc.data().expiresAt.toMillis() <= Date.now()).slice(0, 100);
  let cleaned = 0;
  for (const doc of expired) {
    // A reservation nobody finished is a failure the page may never have reported (closed tab, crash, lost sign-in):
    // keep a trace before the reservation itself is removed.
    if (doc.data().status === 'pending') await logAbandonedUpload(doc.data());
    try {await discardHomeworkUpload(doc.id, undefined, true); cleaned++;} catch {console.error('Homework upload cleanup deferred');}
  }
  return {cleaned, hasMore: expired.length === 100};
}
async function logAbandonedUpload(value: FirebaseFirestore.DocumentData) {
  const arrived = await bucket().file(String(value.path)).exists().then(([exists]) => exists).catch(() => false);
  const url = typeof value.uploadUrl === 'string' ? value.uploadUrl : '';
  await logServerFailure({
    flow: 'upload', stage: arrived ? 'submit' : 'transfer', code: arrived ? 'ABANDONED_AFTER_TRANSFER' : 'ABANDONED_TRANSFER',
    message: arrived ? '파일은 도착했지만 제출 저장까지 가지 않았어요(1시간 경과).' : '업로드 예약 뒤 파일이 도착하지 않았어요(1시간 경과).',
    at: typeof value.createdAt === 'string' ? value.createdAt : undefined, // when the student tried, not when the nightly job noticed
    role: 'student', userUid: value.userUid, studentId: value.studentId, classId: value.classId, assignmentId: value.assignmentId,
    store: !url ? undefined : isR2UploadUrl(url) ? 'r2' : 'firebase', contentType: value.contentType, extension: extensionOf(String(value.fileName ?? '')),
    size: typeof value.size === 'number' ? value.size : undefined,
  });
}
/** Checks that each staged upload really arrived, before the submission transaction uses it. */
export async function verifiedHomeworkUploads(uid: string, assignmentId: string, submissionType: AssignmentSubmissionType, uploadIds: string[]) {
  const uploadDocs = await Promise.all(uploadIds.map(uploadId => db().doc(`uploads/${uploadId}`).get()));
  const uploads = await Promise.all(uploadDocs.map(async doc => {
    const value = doc.data();
    if (!canUseUpload(uid, assignmentId, value) || !value || value.expiresAt.toMillis() < Date.now()) throw new ApiError(400, '첨부파일을 다시 올려 주세요.', 'UPLOAD_INVALID');
    // Recheck the manifest here as well as at init: clients cannot bypass the
    // teacher's answer format by submitting an existing pending upload ID.
    uploadPolicy(value.contentType, value.size, submissionType);
    const [metadata] = await bucket().file(value.path).getMetadata().catch(() => { throw new ApiError(409, '아직 파일 전송 중이에요. 잠시 뒤 다시 제출해 주세요.', 'UPLOAD_INCOMPLETE'); });
    if (Number(metadata.size) !== value.size || metadata.contentType !== value.contentType) throw new ApiError(400, '파일 정보가 달라요. 다시 올려 주세요.', 'UPLOAD_MISMATCH');
    // The preview is optional: a missing or mismatched one just falls back to the full photo.
    const thumbnail = value.thumbnailPath ? (await bucket().file(value.thumbnailPath).getMetadata().catch(() => [null]))[0] : null;
    const thumbnailPath = thumbnail && Number(thumbnail.size) === value.thumbnailSize && thumbnail.contentType === 'image/jpeg' ? value.thumbnailPath : undefined;
    return {id: doc.id, path: value.path, fileName: value.fileName, contentType: value.contentType, size: value.size, ...(thumbnailPath ? {thumbnailPath, thumbnailSize: value.thumbnailSize} : {})};
  }));
  return {uploadDocs, uploads};
}
/** Marks the photos that will be tidied after the answer (photo-tidy/jobs.ts). False when nothing is to be done. */
export async function markForTidying(ownerUid: unknown, uploads: {contentType: string; tidying?: boolean}[]) {
  const photos = uploads.filter(upload => tidyable(upload.contentType));
  if (!photos.length || !await autoTidyFor(ownerUid)) return false;
  photos.forEach(upload => {upload.tidying = true;});
  return true;
}
/** Inside the submission transaction: stored files start counting toward the teacher's storage. */
export function markHomeworkUploadsSubmitted(tx: FirebaseFirestore.Transaction, uploadDocs: FirebaseFirestore.DocumentSnapshot[], uploads: {size: number; thumbnailSize?: number}[], submissionId: string, ownerUid: unknown) {
  const month = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit'}).format(new Date());
  uploadDocs.forEach((doc, index) => {
    tx.update(doc.ref, {status: 'submitted', submissionId, storedBytes: uploads[index].size + (uploads[index].thumbnailSize ?? 0)});
    if (ownerUid) tx.set(db().doc(`uploadTransferStats/homework_${doc.id}`), {ownerUid, bytes: doc.data()!.size, month, createdAt: new Date().toISOString(), source: 'homework'});
  });
}
