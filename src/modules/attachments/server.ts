import 'server-only';
import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server';
import {firebaseBucket, db} from '@/lib/server/admin';
import {assertOrigin, requireTeacher} from '@/lib/server/auth';
import {r2Configured, r2Delete, r2Download, r2Exists, r2ReadUrl, r2UploadUrl} from '@/lib/server/r2';
import {runMeteredAi} from '@/lib/server/ai';
import {AiError, completedAiText, providerFailure, readBoundedJson} from '@/lib/server/ai-policy';
import {ApiError} from '@/lib/server/policy';
import {documentText} from './documents';
import {
  AttachError, holdsNoText, keptNote, waitsForReading, STORE_ONLY_NOTE, LESSON_INSTRUCTIONS, LESSON_SCHEMA, MAX_PER_DRAFT, MAX_PER_MESSAGE, PREVIEW_CHARS, READ_INSTRUCTIONS, TEXT_MAX, TIMETABLE_INSTRUCTIONS, TIMETABLE_SCHEMA,
  assertContent, attachmentInput, attachmentLink, clip, extensionOf, jsonPrefix, lessonDraft, r2Access, r2HasRoom, r2Opened, r2QuotaBytes, sizeLimit, tidy, timetableDraft,
  type AttachKind, type AttachStatus, type AttachmentView, type R2Access,
} from './policy';

/**
 * Teacher attachments (Berry, timetable, lesson log). The browser uploads straight to storage (R2 or Firebase, see
 * `original`) with a signed URL, so no file body passes through Vercel. Reading turns the file into text once. The original STAYS in Storage (owner's
 * rule, 2026-11-25): the text is only the context Berry answers from, a long document is read again from the original
 * when Berry needs more than the kept text, and the teacher can download the original through a short-lived link.
 * Nothing here deletes a finished file by itself; only the teacher's own remove does.
 */
type Doc = {name: string; kind: AttachKind; size: number; path: string; status: AttachStatus; stored: boolean; text: string; fullChars?: number; error: string | null; createdAt: string; readAt?: string; store?: 'r2'; takenOn?: string};
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const ID = /^[A-Za-z0-9]{12,40}$/, UPLOAD_WINDOW = 15 * 60_000, STALE_MS = 60 * 60_000, DOWNLOAD_WINDOW = 5 * 60_000, MATERIAL_MAX = 20_000;
const files = (uid: string) => db().collection('teacherAttachments').doc(uid).collection('files');
const pathOf = (uid: string, id: string) => `teacher-attachments/${uid}/${id}`;
const model = () => process.env.ATTACH_AI_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
const transcribeModel = () => process.env.ATTACH_TRANSCRIBE_MODEL?.trim() || 'gpt-transcribe';
export const attachmentsAvailable = () => process.env.ATTACHMENTS_DISABLED !== 'true' && Boolean(process.env.OPENAI_API_KEY?.trim());
const view = (id: string, doc: Doc): AttachmentView => ({id, name: doc.name, kind: doc.kind, size: doc.size, status: doc.status, chars: doc.text.length, preview: doc.text.slice(0, PREVIEW_CHARS), error: doc.error, createdAt: doc.createdAt});
const safeId = (value: unknown) => {if (typeof value !== 'string' || !ID.test(value)) throw new ApiError(400, '첨부 파일을 확인해 주세요.'); return value;};

/**
 * Where each original lives. `store: 'r2'` = Cloudflare R2 (attachments bucket); no `store` = Firebase Storage, which is
 * every file uploaded before the switch. Both keep working side by side; nothing is moved between them.
 */
const r2Bucket = () => process.env.R2_ATTACHMENTS_BUCKET?.trim() || '';
const r2Ready = () => Boolean(r2Bucket()) && r2Configured(r2Bucket());
const original = (doc: Pick<Doc, 'path' | 'store'>) => doc.store === 'r2' ? {
  exists: () => r2Exists(doc.path, r2Bucket()),
  download: () => r2Download(doc.path, r2Bucket()),
  remove: () => r2Delete(doc.path, r2Bucket()),
  readUrl: (disposition: string) => {const now = new Date(); return r2ReadUrl(doc.path, {accessibleAt: now, expires: new Date(now.getTime() + DOWNLOAD_WINDOW), responseDisposition: disposition, bucket: r2Bucket()});},
} : {
  exists: async () => (await firebaseBucket().file(doc.path).exists())[0],
  download: async () => new Uint8Array((await firebaseBucket().file(doc.path).download())[0]),
  remove: async () => {await firebaseBucket().file(doc.path).delete();},
  readUrl: async (disposition: string) => (await firebaseBucket().file(doc.path).getSignedUrl({version: 'v4', action: 'read', expires: Date.now() + DOWNLOAD_WINDOW, responseDisposition: disposition}))[0],
};
const remove = (doc: Pick<Doc, 'path' | 'store'>) => original(doc).remove().catch(() => {});
const UPLOAD_TYPE = 'application/octet-stream';
const firebaseUploadUrl = async (path: string, size: number) => (await firebaseBucket().file(path).getSignedUrl({version: 'v4', action: 'write', expires: Date.now() + UPLOAD_WINDOW, contentType: UPLOAD_TYPE, extensionHeaders: {'content-length': String(size)}}))[0];
const uploadUrl = (doc: Pick<Doc, 'path' | 'store' | 'size'>) => doc.store === 'r2' ? r2UploadUrl(doc.path, {size: doc.size, contentType: UPLOAD_TYPE, seconds: UPLOAD_WINDOW / 1000, bucket: r2Bucket()}) : firebaseUploadUrl(doc.path, doc.size);

let r2Cached: {at: number; value: R2Access} | undefined;
async function r2Switch() {
  if (r2Cached && Date.now() - r2Cached.at < 60_000) return r2Cached.value;
  const value = r2Access((await db().doc('featureAccess/attachmentsR2').get()).data());
  r2Cached = {at: Date.now(), value};
  return value;
}
/** R2 when the switch is open for this teacher, R2 is set up and the teacher's R2 total stays under the quota; else Firebase. */
async function chooseStore(uid: string, role: string, size: number): Promise<'r2' | undefined> {
  try {
    if (!r2Ready() || !r2Opened(await r2Switch(), uid, role, process.env.ATTACHMENTS_R2_DISABLED)) return undefined;
    // One equality filter only, so no composite index is needed (an aggregate with two filters asked for one).
    const snap = await files(uid).where('store', '==', 'r2').select('size', 'stored').get();
    const used = snap.docs.reduce((sum, doc) => sum + (doc.get('stored') === true ? Number(doc.get('size')) || 0 : 0), 0);
    return r2HasRoom(used, size, r2QuotaBytes(process.env.ATTACHMENTS_R2_QUOTA_GB)) ? 'r2' : undefined;
  } catch (error) {
    // Any doubt about R2 sends the file to Firebase, as before the switch.
    console.warn('Attachment R2 check failed, using Firebase', (error as {code?: unknown}).code ?? (error as Error).message);
    return undefined;
  }
}

async function openAi(path: string, init: RequestInit, timeout: number, failure: string) {
  const signal = AbortSignal.timeout(timeout);
  let response: Response;
  try {response = await fetch(`https://api.openai.com/v1/${path}`, {...init, headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, ...init.headers}, signal, cache: 'no-store'});}
  catch {throw new AiError(signal.aborted ? 504 : 503, failure, signal.aborted ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE');}
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 400 || response.status === 413) throw new ApiError(422, '이 파일은 읽을 수 없었어요. 더 작게 나누거나 다른 형식으로 올려 주세요.', 'ATTACH_UNREADABLE');
    throw providerFailure(response.status);
  }
  return response;
}
const responses = (body: object, failure: string) => openAi('responses', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({model: model(), service_tier: 'default', store: false, reasoning: {effort: 'none'}, ...body})}, 100_000, failure);

/**
 * One metered model answer for other teacher modules (평어, 공문). `format` asks for strict JSON; `nonce` lets the
 * same material be asked again (a teacher pressing "다시 정리").
 */
export async function teacherAiText(uid: string, tool: string, instructions: string, material: string, options: {maxTokens?: number; format?: {name: string; schema: object}; nonce?: string} = {}) {
  return runMeteredAi(uid, tool, model(), hash(JSON.stringify([tool, instructions, material, options.nonce ?? ''])), async observe => {
    const response = await responses({
      max_output_tokens: options.maxTokens ?? 2000, instructions,
      ...(options.format ? {text: {format: {type: 'json_schema', name: options.format.name, strict: true, schema: options.format.schema}}} : {}),
      input: [{role: 'user', content: [{type: 'input_text', text: material}]}],
    }, '정리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    const payload = await readBoundedJson(response, 512 * 1024);
    observe(payload, {serviceTier: 'default'});
    return completedAiText(payload);
  });
}

/** Photo or PDF → text, by the model. */
async function seeText(uid: string, doc: Doc, bytes: Uint8Array) {
  const base64 = Buffer.from(bytes).toString('base64'), mime = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg';
  const content = doc.kind === 'pdf' ? {type: 'input_file', filename: 'document.pdf', file_data: `data:application/pdf;base64,${base64}`} : {type: 'input_image', image_url: `data:${mime};base64,${base64}`, detail: 'high'};
  return runMeteredAi(uid, 'attachment-read', model(), hash(bytes), async observe => {
    const response = await responses({max_output_tokens: 8000, instructions: READ_INSTRUCTIONS, input: [{role: 'user', content: [content]}]}, '파일을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
    const payload = await readBoundedJson(response, 512 * 1024);
    observe(payload, {serviceTier: 'default'});
    return completedAiText(payload);
  });
}
const AUDIO_TYPES: Record<string, string> = {m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg'};
/** Recording → text. */
async function hearText(uid: string, doc: Doc, bytes: Uint8Array) {
  const extension = extensionOf(doc.name), name = transcribeModel();
  return runMeteredAi(uid, 'attachment-audio', name, hash(bytes), async observe => {
    const form = new FormData();
    form.set('file', new Blob([Uint8Array.from(bytes)], {type: AUDIO_TYPES[extension] ?? 'application/octet-stream'}), `recording.${extension || 'm4a'}`);
    form.set('model', name); form.set('language', 'ko'); form.set('response_format', 'json');
    const response = await openAi('audio/transcriptions', {method: 'POST', body: form}, 100_000, '녹음을 글로 옮기지 못했어요. 잠시 후 다시 시도해 주세요.');
    const payload = await readBoundedJson(response, 1024 * 1024) as {text?: unknown};
    observe(payload);
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text) throw new ApiError(422, '녹음에서 말소리를 알아듣지 못했어요.', 'ATTACH_EMPTY');
    return text;
  });
}

/** Closes uploads that never finished (a closed tab, a lost connection). Finished files are never touched. */
async function prune(uid: string) {
  const snap = await files(uid).where('status', '==', 'uploading').limit(50).get(), cutoff = new Date(Date.now() - STALE_MS).toISOString();
  await Promise.all(snap.docs.map(async doc => {
    const data = doc.data() as Doc;
    if (data.createdAt >= cutoff) return;
    await remove(data);
    await doc.ref.update({stored: false, status: 'failed', error: '올리기가 끝나지 않았어요. 다시 올려 주세요.'});
  }));
}
async function create(uid: string, role: string, input: Record<string, unknown>) {
  let file: ReturnType<typeof attachmentInput>;
  try {file = attachmentInput(input);} catch (error) {throw new ApiError(400, (error as Error).message);}
  await prune(uid);
  const ref = files(uid).doc(), path = pathOf(uid, ref.id), store = await chooseStore(uid, role, file.size);
  const doc: Doc = {...file, path, status: 'uploading', stored: true, text: '', error: null, createdAt: new Date().toISOString(), ...(store ? {store} : {})};
  await ref.set(doc);
  return {id: ref.id, uploadUrl: await uploadUrl(doc), headers: {'Content-Type': UPLOAD_TYPE}};
}
/**
 * The browser could not send the file to R2 (a school network blocking the address, a CORS hiccup): the same upload
 * moves to Firebase and the browser tries once more there, so the teacher never sees R2 fail.
 */
async function fallback(uid: string, id: string) {
  const {ref, doc} = await owned(uid, id);
  if (doc.status !== 'uploading') throw new ApiError(409, '이미 올라간 파일이에요.', 'ATTACH_NOT_UPLOADING');
  if (doc.store !== 'r2') return {id: ref.id, uploadUrl: await uploadUrl(doc), headers: {'Content-Type': UPLOAD_TYPE}};
  await remove(doc);
  const next: Doc = {...doc, createdAt: new Date().toISOString()};
  delete next.store;
  await ref.set(next);
  console.warn('Attachment upload fell back to Firebase');
  return {id: ref.id, uploadUrl: await uploadUrl(next), headers: {'Content-Type': UPLOAD_TYPE}};
}
async function owned(uid: string, id: string) {
  const ref = files(uid).doc(safeId(id)), snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, '첨부 파일을 찾을 수 없어요. 다시 올려 주세요.', 'NOT_FOUND');
  return {ref, doc: snap.data() as Doc};
}
async function read(uid: string, id: string) {
  const {ref, doc} = await owned(uid, id);
  // A photo kept without reading is read when someone asks for its words.
  const kept = doc.status === 'read' && waitsForReading(doc.kind, doc.text);
  if (doc.status === 'read' && !kept) return view(ref.id, doc);
  if (!doc.stored) throw new ApiError(409, '파일을 다시 올려 주세요.', 'ATTACH_GONE');
  // The original is kept whether or not it could be read: the teacher can still download it.
  const done = async (patch: Partial<Doc>) => {const next = {...doc, ...patch, readAt: new Date().toISOString()}; await ref.set(next); return view(ref.id, next);};
  if (doc.kind === 'file') {
    // Nothing to read: only confirm that the upload arrived.
    const exists = await original(doc).exists().catch(() => false);
    if (!exists) throw new ApiError(409, '파일이 아직 다 올라가지 않았어요. 잠시 뒤 다시 눌러 주세요.', 'ATTACH_NOT_UPLOADED');
    return done({status: 'read', text: STORE_ONLY_NOTE, fullChars: STORE_ONLY_NOTE.length, error: null});
  }
  let bytes: Uint8Array;
  try {bytes = await original(doc).download();}
  catch {throw new ApiError(409, '파일이 아직 다 올라가지 않았어요. 잠시 뒤 다시 눌러 주세요.', 'ATTACH_NOT_UPLOADED');}
  try {
    if (bytes.length > sizeLimit(doc.kind)) throw new AttachError('파일이 너무 커요.');
    assertContent(doc.kind, bytes);
    const text = documentText(doc.kind, bytes) ?? tidy(doc.kind === 'audio' ? await hearText(uid, doc, bytes) : await seeText(uid, doc, bytes));
    if (!text) throw new AttachError('파일에서 읽을 글이 없었어요.');
    return done({status: 'read', text: clip(text), fullChars: text.length, error: null});
  } catch (error) {
    // A busy or unreachable model leaves the file unread so the same upload can be read again.
    // So does the same picture being read twice at once (409), which a batch of 30 photos can hold.
    if (error instanceof AiError && (error.status >= 500 || error.status === 409)) throw error;
    // A kept photo stays as it is: it may already hang in a room or go with a notice.
    if (kept) throw error instanceof ApiError ? error : new ApiError(422, error instanceof AttachError ? error.message : '사진에서 글을 읽지 못했어요.', 'ATTACH_UNREADABLE');
    return done({status: 'failed', text: '', error: error instanceof AttachError || error instanceof ApiError ? error.message : '파일을 읽지 못했어요. 다른 형식으로 저장해 다시 올려 주세요.'});
  }
}
/**
 * Keeps an uploaded file without reading it: no AI, no cost. For files that are only handed on (알림장 사진·가정통신문).
 * The upload is confirmed the same way; the file then sits in the teacher's library like any other.
 */
async function keep(uid: string, id: string) {
  const {ref, doc} = await owned(uid, id);
  if (doc.status === 'read') return view(ref.id, doc);
  if (!doc.stored) throw new ApiError(409, '파일을 다시 올려 주세요.', 'ATTACH_GONE');
  if (!await original(doc).exists().catch(() => false)) throw new ApiError(409, '파일이 아직 다 올라가지 않았어요. 잠시 뒤 다시 눌러 주세요.', 'ATTACH_NOT_UPLOADED');
  const note = keptNote(doc.kind), next: Doc = {...doc, status: 'read', text: note, fullChars: note.length, error: null, readAt: new Date().toISOString()};
  await ref.set(next);
  return view(ref.id, next);
}
/** Name, kind and size of the teacher's own stored files, in the order asked. Unknown, unfinished or foreign ids are refused. */
export async function attachmentInfo(uid: string, ids: string[]) {
  return Promise.all(ids.map(async id => {
    const {ref, doc} = await owned(uid, id);
    if (!doc.stored || doc.status === 'uploading') throw new ApiError(409, '파일이 아직 다 올라가지 않았어요.', 'ATTACH_NOT_UPLOADED');
    return {id: ref.id, name: doc.name, kind: doc.kind, size: doc.size};
  }));
}
export type AttachedPhoto = {id: string; name: string; kind: AttachKind; takenOn: string | null};
/** The teacher's own stored files for the exhibition, in the order asked. Foreign, unfinished or removed ones are refused. */
export async function attachedPhotos(uid: string, ids: string[]): Promise<AttachedPhoto[]> {
  const snaps = ids.length ? await db().getAll(...ids.map(id => files(uid).doc(safeId(id)))) : [];
  return snaps.map(snap => {
    const doc = snap.data() as Doc | undefined;
    if (!doc || !doc.stored || doc.status === 'uploading') throw new ApiError(404, '사진을 찾을 수 없어요. 다시 붙여 주세요.', 'ATTACH_GONE');
    return {id: snap.id, name: doc.name, kind: doc.kind, takenOn: doc.takenOn ?? null};
  });
}
/** The bytes of one original, for server work on the teacher's behalf. They never leave the server through this. */
export async function attachmentBytes(uid: string, id: string): Promise<{name: string; kind: AttachKind; bytes: Uint8Array}> {
  const {doc} = await owned(uid, id);
  if (!doc.stored || doc.status === 'uploading') throw new ApiError(404, '사진 원본이 남아 있지 않아요.', 'ATTACH_GONE');
  return {name: doc.name, kind: doc.kind, bytes: await original(doc).download()};
}
/** The files of the teacher's latest Berry message, so "이 사진들" needs no list of ids from the model. Kept for a day. */
const SENT_FOR = 24 * 60 * 60_000;
export const rememberSent = (uid: string, ids: string[]) => db().collection('teacherAttachments').doc(uid).set({lastSent: {ids, at: new Date().toISOString()}}, {merge: true});
export async function lastSent(uid: string): Promise<string[]> {
  const sent = (await db().collection('teacherAttachments').doc(uid).get()).data()?.lastSent as {ids?: unknown; at?: unknown} | undefined;
  if (!sent || !Array.isArray(sent.ids) || typeof sent.at !== 'string' || Date.now() - Date.parse(sent.at) > SENT_FOR) return [];
  return sent.ids.filter((id): id is string => typeof id === 'string' && ID.test(id));
}
async function destroy(uid: string, id: string) {
  const ref = files(uid).doc(safeId(id)), snap = await ref.get();
  if (snap.exists) {if ((snap.data() as Doc).stored) await remove(snap.data() as Doc); await ref.delete();}
  return {deleted: snap.exists};
}

/**
 * Read attachments by id, for Berry and for drafts. Unknown, unread or foreign ids are refused.
 * `full`: a file read before the kept text grew (it stopped at 60,000) is read again from the original, up to TEXT_MAX.
 */
export async function attachmentTexts(uid: string, ids: unknown, max = MAX_PER_MESSAGE, options: {full?: boolean} = {}) {
  if (!Array.isArray(ids) || ids.length > max) throw new ApiError(400, `파일은 한 번에 ${max}개까지 붙일 수 있어요.`);
  const unique = [...new Set(ids.map(safeId))], snaps = unique.length ? await db().getAll(...unique.map(id => files(uid).doc(id))) : [];
  const docs = snaps.map(snap => {
    const doc = snap.data() as Doc | undefined;
    if (!doc || doc.status !== 'read') throw new ApiError(400, '아직 읽지 못한 파일이 있어요. 파일을 다시 붙여 주세요.', 'ATTACH_NOT_READY');
    return {id: snap.id, doc};
  });
  return Promise.all(docs.map(async ({id, doc}) => {
    let text = doc.text;
    if (options.full && doc.stored && (doc.fullChars ?? 0) > text.length && text.length < TEXT_MAX) {
      try {text = clip(documentText(doc.kind, await original(doc).download()) ?? text);} catch {text = doc.text;}
    }
    return {id, name: doc.name, kind: doc.kind, text};
  }));
}
export async function attachmentPage(uid: string, id: unknown, offset: number, size: number) {
  let {ref, doc} = await owned(uid, typeof id === 'string' ? id : '');
  // An unread photo is read now that its words are wanted.
  if (doc.status === 'read' && waitsForReading(doc.kind, doc.text)) {await read(uid, ref.id); ({ref, doc} = await owned(uid, ref.id));}
  if (doc.status !== 'read') throw new ApiError(400, doc.error ?? '아직 읽지 못한 파일이에요.', 'ATTACH_NOT_READY');
  // The kept text stops at TEXT_MAX. Past that, a document the server reads by itself is read again from the original.
  const longer = doc.stored && (doc.fullChars ?? 0) > doc.text.length, beyond = longer && offset + size >= doc.text.length;
  let source = doc.text;
  if (beyond) {
    try {source = documentText(doc.kind, await original(doc).download()) ?? doc.text;} catch {source = doc.text;}
  }
  const total = beyond || !longer ? source.length : doc.fullChars!;
  const start = Math.min(Math.max(0, offset), source.length), text = jsonPrefix(source.slice(start, start + size), size), end = start + text.length;
  // next_offset stands before the text: a reader that cuts long results never loses the way to the next page.
  return {attachment_id: ref.id, name: doc.name, total_chars: total, offset: start, next_offset: end < total ? end : null, text, original_link: doc.stored ? attachmentLink(ref.id) : null};
}
/** A short-lived address of the original file, for its owner only. */
/** A short-lived address for one original. The caller has already decided that the reader may have it. */
export async function downloadUrl(uid: string, id: string) {
  const {doc} = await owned(uid, id);
  if (!doc.stored || doc.status === 'uploading') throw new ApiError(410, '이 파일은 원본이 남아 있지 않아요. 다시 올려 주세요.', 'ATTACH_GONE');
  return original(doc).readUrl(`attachment; filename*=UTF-8''${encodeURIComponent(doc.name)}`);
}
export async function recentAttachments(uid: string, limit = 30) {
  const snap = await files(uid).orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map(doc => ({file: view(doc.id, doc.data() as Doc), stored: (doc.data() as Doc).stored})).filter(({file}) => file.status === 'read').map(({file, stored}) => ({attachment_id: file.id, name: file.name, kind: file.kind, chars: file.chars, uploaded_at: file.createdAt, original_link: stored ? attachmentLink(file.id) : null}));
}

/** Every file the teacher has handed over (Berry chat, notebook, student notes, official documents), newest first. */
async function library(uid: string) {
  const snap = await files(uid).orderBy('createdAt', 'desc').limit(500).get();
  return {files: snap.docs.map(doc => ({doc: doc.data() as Doc, id: doc.id})).filter(({doc}) => doc.stored && doc.status !== 'uploading').map(({doc, id}) => ({...view(id, doc), preview: holdsNoText(doc.text) ? '' : doc.text.slice(0, PREVIEW_CHARS)}))};
}

/** Timetable cells or lesson log lines from attachments and/or typed text. Nothing is saved here. */
async function draft(uid: string, input: Record<string, unknown>) {
  const purpose = input.purpose === 'timetable' || input.purpose === 'lesson' ? input.purpose : null;
  if (!purpose) throw new ApiError(400, '무엇을 만들지 확인해 주세요.');
  const typed = typeof input.text === 'string' ? input.text.trim().slice(0, MATERIAL_MAX) : '';
  const attached = await attachmentTexts(uid, input.attachment_ids ?? [], MAX_PER_DRAFT);
  const material = [...attached.map(file => `[${file.name}]\n${file.text}`), typed].filter(Boolean).join('\n\n').slice(0, MATERIAL_MAX);
  if (!material) throw new ApiError(400, '파일을 붙이거나 내용을 적어 주세요.');
  const timetable = purpose === 'timetable';
  const result = await runMeteredAi(uid, 'attachment-draft', model(), hash(JSON.stringify(['attachment-draft-v1', purpose, material])), async observe => {
    const response = await responses({
      max_output_tokens: 4000, instructions: timetable ? TIMETABLE_INSTRUCTIONS : LESSON_INSTRUCTIONS,
      text: {format: {type: 'json_schema', name: timetable ? 'timetable' : 'lesson_log', strict: true, schema: timetable ? TIMETABLE_SCHEMA : LESSON_SCHEMA}},
      input: [{role: 'user', content: [{type: 'input_text', text: material}]}],
    }, '정리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    const payload = await readBoundedJson(response, 512 * 1024);
    observe(payload, {serviceTier: 'default'});
    try {return JSON.parse(completedAiText(payload)) as unknown;} catch {throw new AiError(502, '정리한 결과를 읽지 못했어요. 다시 시도해 주세요.', 'AI_INVALID_RESPONSE');}
  });
  return timetable ? {purpose, ...timetableDraft(result)} : {purpose, ...lessonDraft(result)};
}

async function body(request: Request) {
  const raw = await request.text();
  if (raw.length > TEXT_MAX) throw new ApiError(413, '내용이 너무 커요.');
  try {const data = JSON.parse(raw || '{}'); if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}
export async function handleAttachments(request: Request, segments: string[]) {
  try {
    const method = request.method, [head, action] = segments;
    if (method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request), available = attachmentsAvailable();
    if (head === 'status' && method === 'GET') return json({available});
    if (!head && method === 'GET') return json(await library(ctx.uid));
    if (method === 'GET' && head && action === 'download') return NextResponse.redirect(await downloadUrl(ctx.uid, head), {status: 302, headers: {'Cache-Control': 'private, no-store'}});
    if (!available) throw new ApiError(503, '파일 읽기를 지금은 쓸 수 없어요.', 'ATTACH_UNAVAILABLE');
    if (method === 'POST' && !head) return json(await create(ctx.uid, ctx.role, await body(request)), 201);
    if (method === 'POST' && head && action === 'fallback') return json(await fallback(ctx.uid, head));
    if (method === 'POST' && head === 'draft' && !action) return json(await draft(ctx.uid, await body(request)));
    if (method === 'POST' && head && action === 'read') return json(await read(ctx.uid, head));
    if (method === 'POST' && head && action === 'keep') return json(await keep(ctx.uid, head));
    if (method === 'POST' && head && action === 'delete') return json(await destroy(ctx.uid, head));
    throw new ApiError(404, '찾을 수 없어요.');
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('Attachments failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
