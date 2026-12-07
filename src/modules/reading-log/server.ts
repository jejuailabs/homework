import 'server-only';
import {randomBytes, randomUUID} from 'node:crypto';
import {NextResponse} from 'next/server';
import {FieldValue} from 'firebase-admin/firestore';
import {bucket, db} from '@/lib/server/admin';
import {assertOrigin, getContext, type Context} from '@/lib/server/auth';
import {ApiError, canManageClass} from '@/lib/server/policy';
import {stableReadUrl} from '@/lib/server/signed-urls';
import {createUploadTransfer} from '@/lib/server/upload-transfer';
import {assignmentSubmissionType} from '@/lib/assignment-submission';
import {COVER_TYPES, LIMITS, ReadingInputError, VOICE_MAX_BYTES, bookInput, bookPatch, bookmarkInput, entryInput, quoteInput, readSettings, seoulToday, settingsInput} from './policy';
import {talkToBerry} from './berry';
import {runMeteredAi} from '@/lib/server/ai';
import {AiError, providerFailure, readBoundedJson} from '@/lib/server/ai-policy';
import {speechTranscript, speechWavSeconds} from '@/modules/speech-studio/policy';
import {createHash} from 'node:crypto';
import type {BerryMessage, Bookmark, BookResponse, CoverKind, ExhibitState, PublicShelf, ReadingBook, ReadingEntry, ReadingHomework, ReadingQuote, ReadingSettings, ShelfResponse, TeacherOverview, TeacherStudentDetail} from './types';

/**
 * 나의 독서 책장. Every book belongs to one student: classes/{classId}/students/{studentId}/readingBooks/{bookId},
 * with entries and Berry talk below it and quotes in readingQuotes beside it. The class document holds the
 * teacher's switches (readingLog). Cover files go straight from the browser to Storage; nothing passes Vercel.
 */
type Data = Record<string, unknown>;
type StoredBook = Omit<ReadingBook, 'id' | 'coverUrl'> & {classId: string; coverPath: string | null; coverUpload?: {id: string; path: string; size: number; contentType: string; kind: CoverKind} | null; lastWrittenAt?: string | null};
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const now = () => new Date().toISOString();
const safeId = (value: unknown, label = '항목') => {if (typeof value !== 'string' || !ID.test(value)) throw new ApiError(400, `${label}을(를) 확인해 주세요.`); return value;};
async function input(request: Request): Promise<Data> {
  const raw = await request.text();
  if (raw.length > 30_000) throw new ApiError(413, '내용이 너무 길어요.');
  try {const data = JSON.parse(raw || '{}'); if (data && typeof data === 'object' && !Array.isArray(data)) return data as Data;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}

/* ---------- references ---------- */
const studentRef = (classId: string, studentId: string) => db().doc(`classes/${classId}/students/${studentId}`);
const books = (classId: string, studentId: string) => studentRef(classId, studentId).collection('readingBooks');
const quotes = (classId: string, studentId: string) => studentRef(classId, studentId).collection('readingQuotes');
const shares = () => db().collection('readingShares');
const alerts = (classId: string) => db().collection(`classes/${classId}/readingAlerts`);

function bookOf(id: string, data: StoredBook, coverUrl: string | null): ReadingBook {
  return {id, title: data.title, author: data.author || '', totalPages: data.totalPages ?? null, status: data.status, startedOn: data.startedOn, finishedOn: data.finishedOn ?? null,
    coverUrl, coverKind: data.coverKind || 'photo', lastPage: data.lastPage || 0, entryCount: data.entryCount || 0, quoteCount: data.quoteCount || 0,
    bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
    exhibit: {state: data.exhibit?.state || 'none', feedback: data.exhibit?.feedback || '', entryIds: data.exhibit?.entryIds || [], requestedAt: data.exhibit?.requestedAt ?? null, reviewedAt: data.exhibit?.reviewedAt ?? null},
    createdAt: data.createdAt, updatedAt: data.updatedAt};
}
const coverUrl = async (data: StoredBook) => data.coverPath ? stableReadUrl(data.coverPath).catch(() => null) : null;
const toBook = async (doc: FirebaseFirestore.DocumentSnapshot) => {const data = doc.data() as StoredBook; return bookOf(doc.id, data, await coverUrl(data));};
type StoredAudio = {path: string; seconds: number; transcript: string};
const entryOf = (doc: FirebaseFirestore.DocumentSnapshot): ReadingEntry => {const d = doc.data()!; return {id: doc.id, date: d.date, pageFrom: d.pageFrom ?? null, pageTo: d.pageTo ?? null, kind: d.kind, text: d.text, source: d.source === 'berry' ? 'berry' : 'self', createdAt: d.createdAt, updatedAt: d.updatedAt};};
/** Entries for the child and the teacher carry a playable link to the child's own recording. Families never get it. */
const entryWithAudio = async (doc: FirebaseFirestore.DocumentSnapshot): Promise<ReadingEntry> => {
  const entry = entryOf(doc), audio = doc.data()?.audio as StoredAudio | undefined;
  return audio?.path ? {...entry, audio: {url: await stableReadUrl(audio.path).catch(() => null), seconds: audio.seconds || 0, transcript: audio.transcript || ''}} : entry;
};
const quoteOf = (doc: FirebaseFirestore.DocumentSnapshot): ReadingQuote & {bookId: string; bookTitle: string} => {const d = doc.data()!; return {id: doc.id, bookId: d.bookId, bookTitle: d.bookTitle || '', page: d.page ?? null, text: d.text, note: d.note || '', style: d.style || 'sunny', createdAt: d.createdAt};};
const berryOf = (doc: FirebaseFirestore.DocumentSnapshot): BerryMessage => {const d = doc.data()!; return {id: doc.id, role: d.role, text: d.text, mode: d.mode, flag: d.flag ?? null, createdAt: d.createdAt};};

/* ---------- student scope ---------- */
type StudentScope = {ctx: Context & {classId: string; studentId: string}; classId: string; studentId: string; studentName: string; ownerUid: string; settings: ReadingSettings; homework: ReadingHomework[]};
async function readingHomework(classId: string, studentId: string): Promise<ReadingHomework[]> {
  const tasks = await db().collection('assignments').where('classId', '==', classId).where('submissionType', '==', 'reading').limit(30).get();
  const open = tasks.docs.filter(doc => {const d = doc.data(); return d.visibility !== 'hidden' && Array.isArray(d.targetStudentIds) && d.targetStudentIds.includes(studentId) && assignmentSubmissionType(d.submissionType) === 'reading';});
  if (!open.length) return [];
  const sent = await db().getAll(...open.map(doc => db().doc(`submissions/${doc.id}_${studentId}`)));
  return open.map((doc, index) => ({id: doc.id, title: String(doc.data().title || ''), description: String(doc.data().description || ''), dueAt: doc.data().dueAt ?? null, submitted: sent[index].exists, status: sent[index].data()?.status ?? null}))
    .sort((a, b) => (a.dueAt || '9').localeCompare(b.dueAt || '9'));
}
async function studentScope(request: Request): Promise<StudentScope> {
  const ctx = await getContext(request);
  if (ctx.role !== 'student' || !ctx.classId || !ctx.studentId) throw new ApiError(403, '학생 화면에서 이용해 주세요.', 'FORBIDDEN');
  const [student, cls] = await Promise.all([studentRef(ctx.classId, ctx.studentId).get(), db().doc(`classes/${ctx.classId}`).get()]);
  if (!student.exists || student.data()?.disabled || student.data()?.authUid !== ctx.uid || !cls.exists) throw new ApiError(403, '학생 정보를 다시 확인해 주세요.', 'FORBIDDEN');
  const settings = readSettings(cls.data()?.readingLog), homework = await readingHomework(ctx.classId, ctx.studentId);
  // The teacher opens the shelf: either the class switch or a reading homework given to this child.
  if (!settings.enabled && !homework.length) throw new ApiError(403, '선생님이 독서 책장을 열어 주시면 쓸 수 있어요.', 'READING_OFF');
  return {ctx: ctx as StudentScope['ctx'], classId: ctx.classId, studentId: ctx.studentId, studentName: String(student.data()?.name || ''), ownerUid: String(cls.data()?.ownerUid || ''), settings, homework};
}
async function ownBook(scope: StudentScope, bookId: unknown) {
  const ref = books(scope.classId, scope.studentId).doc(safeId(bookId, '책')), snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, '책을 찾을 수 없어요.', 'NOT_FOUND');
  return {ref, snap, data: snap.data() as StoredBook};
}
async function berryLeft(scope: StudentScope) {
  if (!scope.settings.berry) return null;
  const used = (await studentRef(scope.classId, scope.studentId).collection('readingBerryUsage').doc(seoulToday()).get()).data()?.count ?? 0;
  return Math.max(0, scope.settings.berryDailyLimit - used);
}
/** Approved records that change go back to the teacher before families see them again. */
const reExhibit = (data: StoredBook, entryId?: string): Data => data.exhibit?.state === 'approved' && (!entryId || data.exhibit.entryIds?.includes(entryId)) ? {'exhibit.state': 'pending', 'exhibit.requestedAt': now()} : {};

async function shelf(scope: StudentScope): Promise<ShelfResponse> {
  const snap = await books(scope.classId, scope.studentId).orderBy('updatedAt', 'desc').limit(LIMITS.books).get();
  return {settings: scope.settings, books: await Promise.all(snap.docs.map(toBook)), homework: scope.homework, berryLeft: await berryLeft(scope), studentName: scope.studentName};
}
async function createBook(scope: StudentScope, data: Data) {
  const value = bookInput(data, seoulToday());
  const count = await books(scope.classId, scope.studentId).count().get();
  if (count.data().count >= LIMITS.books) throw new ApiError(400, `책장에는 ${LIMITS.books}권까지 꽂을 수 있어요.`);
  const at = now(), ref = books(scope.classId, scope.studentId).doc();
  const stored: StoredBook = {...value, classId: scope.classId, status: 'reading', finishedOn: null, coverPath: null, coverKind: 'photo', coverUpload: null, lastPage: 0, entryCount: 0, quoteCount: 0, bookmarks: [],
    exhibit: {state: 'none', feedback: '', entryIds: [], requestedAt: null, reviewedAt: null}, lastWrittenAt: null, createdAt: at, updatedAt: at};
  await ref.set(stored);
  return bookOf(ref.id, stored, null);
}
async function bookDetail(scope: StudentScope, bookId: string): Promise<BookResponse> {
  const {ref, snap} = await ownBook(scope, bookId);
  const [entries, quoteRows, talk] = await Promise.all([
    ref.collection('entries').orderBy('date', 'desc').limit(LIMITS.entries).get(),
    quotes(scope.classId, scope.studentId).where('bookId', '==', ref.id).limit(LIMITS.quotes).get(),
    scope.settings.berry ? ref.collection('berry').orderBy('createdAt', 'desc').limit(LIMITS.berryHistory).get() : null,
  ]);
  return {book: await toBook(snap), entries: (await Promise.all(entries.docs.map(entryWithAudio))).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    quotes: quoteRows.docs.map(quoteOf).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), berry: talk ? talk.docs.map(berryOf).reverse() : [], settings: scope.settings, berryLeft: await berryLeft(scope)};
}
async function updateBook(scope: StudentScope, bookId: string, data: Data) {
  const {ref, data: old} = await ownBook(scope, bookId), patch = bookPatch(data, seoulToday());
  const startedOn = patch.startedOn ?? old.startedOn, finishedOn = patch.status ? patch.finishedOn : old.finishedOn;
  if (finishedOn && finishedOn < startedOn) throw new ApiError(400, '다 읽은 날은 시작한 날보다 뒤여야 해요.');
  await ref.update({...patch, ...(patch.title !== undefined || patch.author !== undefined ? reExhibit(old) : {}), updatedAt: now()});
  return toBook(await ref.get());
}
async function deleteBook(scope: StudentScope, bookId: string) {
  const {ref, data} = await ownBook(scope, bookId);
  const quoteRows = await quotes(scope.classId, scope.studentId).where('bookId', '==', ref.id).limit(LIMITS.quotes).get();
  const [voiced, pendingVoice] = await Promise.all([ref.collection('entries').limit(LIMITS.entries).get(), ref.collection('audioUploads').limit(200).get()]);
  const files = [...voiced.docs.map(doc => (doc.data().audio as StoredAudio | undefined)?.path), ...pendingVoice.docs.map(doc => String(doc.data().path || ''))].filter(Boolean) as string[];
  const writer = db().bulkWriter();
  for (const doc of quoteRows.docs) writer.delete(doc.ref);
  await writer.close();
  await db().recursiveDelete(ref);
  for (const path of [data.coverPath, data.coverUpload?.path, ...files]) if (path) await bucket().file(path).delete({ignoreNotFound: true}).catch(() => undefined);
  return {deleted: true};
}

/* ---------- cover ---------- */
async function startCover(request: Request, scope: StudentScope, bookId: string, data: Data) {
  const {ref} = await ownBook(scope, bookId);
  const contentType = String(data.contentType || ''), size = Number(data.size), kind: CoverKind = data.kind === 'drawing' ? 'drawing' : 'photo';
  if (!COVER_TYPES.includes(contentType as typeof COVER_TYPES[number])) throw new ApiError(400, 'JPG나 WebP 사진만 올릴 수 있어요.');
  if (!Number.isInteger(size) || size < 1 || size > LIMITS.cover) throw new ApiError(400, '표지 사진이 너무 커요. 다시 골라 주세요.');
  const id = randomUUID(), path = `reading-log/${scope.classId}/${scope.studentId}/${ref.id}/${id}.${contentType === 'image/webp' ? 'webp' : 'jpg'}`;
  const origin = request.headers.get('origin') || new URL(request.url).origin;
  const transfer = await createUploadTransfer(path, contentType, size, origin);
  await ref.update({coverUpload: {id, path, size, contentType, kind}});
  return {uploadId: id, path, ...transfer};
}
async function confirmCover(scope: StudentScope, bookId: string, data: Data) {
  const {ref, data: book} = await ownBook(scope, bookId), pending = book.coverUpload;
  if (!pending || pending.id !== data.uploadId) throw new ApiError(409, '표지 올리기를 다시 시작해 주세요.', 'UPLOAD_INVALID');
  const [meta] = await bucket().file(pending.path).getMetadata().catch(() => [null]);
  if (!meta || Number(meta.size) !== pending.size || meta.contentType !== pending.contentType) throw new ApiError(409, '표지가 다 올라가지 않았어요. 다시 시도해 주세요.', 'UPLOAD_INCOMPLETE');
  await ref.update({coverPath: pending.path, coverKind: pending.kind, coverUpload: null, ...(pending.kind === 'drawing' || book.coverKind === 'drawing' ? reExhibit(book) : {}), updatedAt: now()});
  if (book.coverPath && book.coverPath !== pending.path) await bucket().file(book.coverPath).delete({ignoreNotFound: true}).catch(() => undefined);
  return toBook(await ref.get());
}

/* ---------- entries, quotes, bookmarks ---------- */
async function saveEntry(scope: StudentScope, bookId: string, data: Data, entryId?: string) {
  const {ref} = await ownBook(scope, bookId), value = entryInput(data, seoulToday());
  const entryRef = entryId ? ref.collection('entries').doc(safeId(entryId, '기록')) : ref.collection('entries').doc();
  const source = data.source === 'berry' ? 'berry' : 'self';
  const voiceRef = typeof data.audioId === 'string' && data.audioId ? ref.collection('audioUploads').doc(safeId(data.audioId, '녹음')) : null;
  if (voiceRef) await checkVoice(voiceRef);
  let dropped: string | null = null;
  const saved = await db().runTransaction(async tx => {
    dropped = null;
    const [fresh, old, voice] = await Promise.all([tx.get(ref), entryId ? tx.get(entryRef) : null, voiceRef ? tx.get(voiceRef) : null]);
    if (voiceRef && (!voice?.exists || !(voice.data()?.transcribedAt || voice.data()?.checkedAt))) throw new ApiError(409, '녹음을 다시 해 주세요.', 'AUDIO_INVALID');
    const previous = (old?.data()?.audio as StoredAudio | undefined) ?? null;
    const audio: StoredAudio | null = voice ? {path: String(voice.data()!.path), seconds: Number(voice.data()!.seconds) || 0, transcript: String(voice.data()!.transcript || '')} : data.removeAudio === true ? null : previous;
    if (previous && previous.path !== audio?.path) dropped = previous.path;
    if (!fresh.exists) throw new ApiError(404, '책을 찾을 수 없어요.', 'NOT_FOUND');
    if (entryId && !old?.exists) throw new ApiError(404, '기록을 찾을 수 없어요.', 'NOT_FOUND');
    const book = fresh.data() as StoredBook;
    if (!entryId && (book.entryCount || 0) >= LIMITS.entries) throw new ApiError(400, `한 책에는 기록을 ${LIMITS.entries}개까지 남길 수 있어요.`);
    const at = now(), stored = {...value, source: entryId ? old!.data()!.source || 'self' : source, createdAt: entryId ? old!.data()!.createdAt : at, updatedAt: at, audio};
    tx.set(entryRef, stored);
    if (voiceRef) tx.delete(voiceRef);
    tx.update(ref, {entryCount: FieldValue.increment(entryId ? 0 : 1), lastPage: Math.max(book.lastPage || 0, value.pageTo || 0), lastWrittenAt: at, updatedAt: at, ...(entryId ? reExhibit(book, entryRef.id) : {})});
    return entryRef;
  });
  if (dropped) await bucket().file(dropped).delete({ignoreNotFound: true}).catch(() => undefined);
  return entryWithAudio(await saved.get());
}
async function deleteEntry(scope: StudentScope, bookId: string, entryId: string) {
  const {ref} = await ownBook(scope, bookId), entryRef = ref.collection('entries').doc(safeId(entryId, '기록'));
  let recording: string | null = null;
  await db().runTransaction(async tx => {
    const [fresh, entry] = await Promise.all([tx.get(ref), tx.get(entryRef)]);
    if (!entry.exists) return;
    recording = (entry.data()?.audio as StoredAudio | undefined)?.path || null;
    const book = fresh.data() as StoredBook, kept = (book.exhibit?.entryIds || []).filter(id => id !== entryRef.id);
    tx.delete(entryRef);
    tx.update(ref, {entryCount: FieldValue.increment(-1), 'exhibit.entryIds': kept, ...reExhibit(book, entryRef.id), ...(book.exhibit?.state !== 'none' && !kept.length ? {'exhibit.state': 'none'} : {}), updatedAt: now()});
  });
  if (recording) await bucket().file(recording).delete({ignoreNotFound: true}).catch(() => undefined);
  return {deleted: true};
}
async function addQuote(scope: StudentScope, bookId: string, data: Data) {
  const {ref, data: book} = await ownBook(scope, bookId), value = quoteInput(data);
  if ((book.quoteCount || 0) >= LIMITS.quotes) throw new ApiError(400, `한 책에는 문장을 ${LIMITS.quotes}개까지 모을 수 있어요.`);
  const quoteRef = quotes(scope.classId, scope.studentId).doc(), at = now();
  const batch = db().batch();
  batch.set(quoteRef, {...value, bookId: ref.id, bookTitle: book.title, createdAt: at});
  batch.update(ref, {quoteCount: FieldValue.increment(1), updatedAt: at});
  await batch.commit();
  return {id: quoteRef.id, ...value, bookId: ref.id, bookTitle: book.title, createdAt: at};
}
async function updateQuoteStyle(scope: StudentScope, quoteId: string, data: Data) {
  const ref = quotes(scope.classId, scope.studentId).doc(safeId(quoteId, '문장'));
  if (!(await ref.get()).exists) throw new ApiError(404, '문장을 찾을 수 없어요.');
  const {style} = quoteInput({text: 'x', style: data.style});
  await ref.update({style});
  return quoteOf(await ref.get());
}
async function deleteQuote(scope: StudentScope, quoteId: string) {
  const ref = quotes(scope.classId, scope.studentId).doc(safeId(quoteId, '문장')), snap = await ref.get();
  if (!snap.exists) return {deleted: true};
  const batch = db().batch();
  batch.delete(ref);
  batch.update(books(scope.classId, scope.studentId).doc(snap.data()!.bookId), {quoteCount: FieldValue.increment(-1)});
  await batch.commit().catch(async () => ref.delete());
  return {deleted: true};
}
async function allQuotes(scope: StudentScope) {
  const snap = await quotes(scope.classId, scope.studentId).orderBy('createdAt', 'desc').limit(500).get();
  return {quotes: snap.docs.map(quoteOf)};
}
async function setBookmarks(scope: StudentScope, bookId: string, change: (marks: Bookmark[]) => Bookmark[]) {
  const {ref} = await ownBook(scope, bookId);
  return db().runTransaction(async tx => {
    const fresh = await tx.get(ref), marks = change(Array.isArray(fresh.data()?.bookmarks) ? fresh.data()!.bookmarks : []);
    if (marks.length > LIMITS.bookmarks) throw new ApiError(400, `책갈피는 ${LIMITS.bookmarks}개까지 꽂을 수 있어요.`);
    tx.update(ref, {bookmarks: marks, updatedAt: now()});
    return {bookmarks: marks};
  });
}

/* ---------- voice records ---------- */
/** A recording kept without a transcript (the recognizer failed) still has to have arrived whole. */
async function checkVoice(voiceRef: FirebaseFirestore.DocumentReference) {
  const voice = await voiceRef.get(), pending = voice.data();
  if (!voice.exists || !pending) throw new ApiError(409, '녹음을 다시 해 주세요.', 'AUDIO_INVALID');
  if (pending.transcribedAt || pending.checkedAt) return;
  const [meta] = await bucket().file(String(pending.path)).getMetadata().catch(() => [null]);
  if (!meta || Number(meta.size) !== pending.size) throw new ApiError(409, '녹음이 다 올라가지 않았어요. 다시 녹음해 주세요.', 'UPLOAD_INCOMPLETE');
  await voiceRef.update({seconds: Math.round((pending.size - 44) / 32_000), checkedAt: now()});
}
/** The recording goes from the browser straight to storage; the server only reads it back to transcribe. */
async function startVoice(request: Request, scope: StudentScope, bookId: string, data: Data) {
  const {ref} = await ownBook(scope, bookId), size = Number(data.size);
  if (!Number.isInteger(size) || size < 44 || size > VOICE_MAX_BYTES) throw new ApiError(400, '녹음은 3분 안으로 해 주세요.', 'AUDIO_TOO_LONG');
  const voiceRef = ref.collection('audioUploads').doc(), path = `reading-log/${scope.classId}/${scope.studentId}/${ref.id}/voice/${voiceRef.id}.wav`;
  const transfer = await createUploadTransfer(path, 'audio/wav', size, request.headers.get('origin') || new URL(request.url).origin);
  await voiceRef.set({path, size, createdAt: now()});
  return {uploadId: voiceRef.id, ...transfer};
}
async function transcribeVoice(scope: StudentScope, bookId: string, uploadId: string) {
  const {ref} = await ownBook(scope, bookId), voiceRef = ref.collection('audioUploads').doc(safeId(uploadId, '녹음')), voice = await voiceRef.get();
  if (!voice.exists) throw new ApiError(409, '녹음을 다시 해 주세요.', 'AUDIO_INVALID');
  const pending = voice.data()!;
  if (pending.transcribedAt) return {text: String(pending.transcript || ''), seconds: Number(pending.seconds) || 0};
  let audio: Uint8Array;
  try {audio = new Uint8Array((await bucket().file(String(pending.path)).download())[0]);}
  catch {throw new ApiError(409, '녹음이 다 올라가지 않았어요. 다시 시도해 주세요.', 'UPLOAD_INCOMPLETE');}
  let seconds: number;
  try {if (audio.length !== pending.size) throw new Error('size'); seconds = speechWavSeconds(audio, VOICE_MAX_BYTES);}
  catch {throw new ApiError(400, '녹음 파일을 읽지 못했어요. 다시 녹음해 주세요.', 'AUDIO_INVALID');}
  if (!process.env.OPENAI_API_KEY?.trim()) throw new AiError(503, '지금은 글로 옮기지 못해요. 녹음은 남겨 두고 직접 적어 주세요.', 'AI_NOT_CONFIGURED');
  const model = process.env.READING_TRANSCRIBE_MODEL?.trim() || process.env.SPEECH_TRANSCRIBE_MODEL?.trim() || 'gpt-transcribe';
  const fingerprint = createHash('sha256').update(audio).digest('hex');
  // Metered against the class teacher's AI usage, like reading Berry.
  const text = await runMeteredAi(scope.ownerUid, 'reading-voice', model, fingerprint, async observe => {
    const form = new FormData();
    form.set('file', new Blob([Uint8Array.from(audio)], {type: 'audio/wav'}), 'reading.wav');
    form.set('model', model); form.set('language', 'ko'); form.set('response_format', 'json');
    const signal = AbortSignal.timeout(60_000);
    let response: Response;
    try {response = await fetch('https://api.openai.com/v1/audio/transcriptions', {method: 'POST', headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`}, body: form, signal, cache: 'no-store'});}
    catch {throw new AiError(signal.aborted ? 504 : 503, '말을 글로 옮기지 못했어요. 잠시 후 다시 시도해 주세요.', signal.aborted ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE');}
    if (!response.ok) {await response.body?.cancel(); throw providerFailure(response.status);}
    const payload = await readBoundedJson(response, 400_000);
    observe(payload, {audioSeconds: seconds});
    return speechTranscript(payload, seconds)?.text.trim().slice(0, LIMITS.entryText) || '';
  }, scope.classId, {trustedClassId: scope.classId});
  await voiceRef.update({seconds, transcript: text, transcribedAt: now()});
  return {text, seconds};
}

/* ---------- exhibit ---------- */
async function requestExhibit(scope: StudentScope, bookId: string, data: Data) {
  const {ref, data: book} = await ownBook(scope, bookId);
  if (!scope.settings.share) throw new ApiError(403, '선생님이 가족 공개를 켜면 전시할 수 있어요.', 'SHARE_OFF');
  const ids = Array.isArray(data.entryIds) ? [...new Set(data.entryIds.map(id => safeId(id, '기록')))] : [];
  if (!ids.length || ids.length > LIMITS.exhibitEntries) throw new ApiError(400, `보여 줄 기록을 1~${LIMITS.exhibitEntries}개 골라 주세요.`);
  const found = await db().getAll(...ids.map(id => ref.collection('entries').doc(id)));
  if (found.some(doc => !doc.exists)) throw new ApiError(400, '고른 기록을 다시 확인해 주세요.');
  const state: ExhibitState = 'pending';
  await ref.update({exhibit: {state, feedback: book.exhibit?.feedback || '', entryIds: ids, requestedAt: now(), reviewedAt: null}, updatedAt: now()});
  return toBook(await ref.get());
}
async function withdrawExhibit(scope: StudentScope, bookId: string) {
  const {ref} = await ownBook(scope, bookId);
  await ref.update({exhibit: {state: 'none', feedback: '', entryIds: [], requestedAt: null, reviewedAt: null}, updatedAt: now()});
  return toBook(await ref.get());
}

/* ---------- teacher ---------- */
async function teacherClass(request: Request, classId: unknown) {
  const ctx = await getContext(request);
  if (ctx.role === 'student') throw new ApiError(403, '선생님만 사용할 수 있어요.', 'FORBIDDEN');
  const cls = await db().doc(`classes/${safeId(classId, '학급')}`).get();
  if (!cls.exists || !canManageClass(ctx.role, ctx.uid, cls.data()?.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
  return {ctx, cls};
}
async function roster(classId: string) {
  const snap = await db().collection(`classes/${classId}/students`).limit(300).get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, name: String(doc.data().name || ''), number: Number(doc.data().number) || 0})).sort((a, b) => a.number - b.number || a.name.localeCompare(b.name, 'ko'));
}
const shareUrl = (request: Request, token: string | undefined) => token ? `${new URL(request.url).origin}/reading-shelf/${token}` : null;
async function overview(request: Request, classId: string): Promise<TeacherOverview> {
  const {cls} = await teacherClass(request, classId), settings = readSettings(cls.data()?.readingLog);
  const students = await roster(cls.id);
  const shelves = await Promise.all(students.map(student => books(cls.id, student.id).limit(LIMITS.books).get()));
  const pending: TeacherOverview['pending'] = [];
  const rows = await Promise.all(students.map(async (student, index) => {
    const docs = shelves[index].docs, data = docs.map(doc => doc.data() as StoredBook);
    for (const doc of docs) if ((doc.data() as StoredBook).exhibit?.state === 'pending') {
      const book = await toBook(doc), entries = book.exhibit.entryIds.length ? await db().getAll(...book.exhibit.entryIds.map(id => doc.ref.collection('entries').doc(id))) : [];
      pending.push({studentId: student.id, studentName: student.name, book, entries: entries.filter(entry => entry.exists).map(entryOf)});
    }
    const last = data.map(book => book.lastWrittenAt || '').sort().at(-1) || null;
    return {...student, reading: data.filter(book => book.status === 'reading').length, done: data.filter(book => book.status === 'done').length, entries: data.reduce((sum, book) => sum + (book.entryCount || 0), 0), lastWrittenAt: last};
  }));
  const alertRows = await alerts(cls.id).orderBy('createdAt', 'desc').limit(30).get();
  return {classId: cls.id, className: String(cls.data()?.name || ''), settings, shareUrl: settings.share ? shareUrl(request, cls.data()?.readingLog?.shareToken) : null, students: rows,
    pending: pending.sort((a, b) => (a.book.exhibit.requestedAt || '').localeCompare(b.book.exhibit.requestedAt || '')),
    alerts: alertRows.docs.map(doc => {const d = doc.data(); return {id: doc.id, studentId: d.studentId, studentName: d.studentName, bookTitle: d.bookTitle, reason: d.reason, excerpt: d.excerpt, createdAt: d.createdAt, seen: d.seen === true};})};
}
async function updateSettings(request: Request, classId: string, data: Data) {
  const {cls} = await teacherClass(request, classId);
  const next = settingsInput(data, readSettings(cls.data()?.readingLog));
  let token: string | undefined = cls.data()?.readingLog?.shareToken;
  if (next.share && !token) {
    token = randomBytes(18).toString('base64url');
    await shares().doc(token).create({classId: cls.id, createdAt: now()});
  }
  await cls.ref.update({readingLog: {...next, ...(token ? {shareToken: token} : {}), updatedAt: now()}});
  return {settings: next, shareUrl: next.share ? shareUrl(request, token) : null};
}
async function studentDetail(request: Request, classId: string, studentId: string): Promise<TeacherStudentDetail> {
  const {cls} = await teacherClass(request, classId);
  const student = await studentRef(cls.id, safeId(studentId, '학생')).get();
  if (!student.exists) throw new ApiError(404, '학생을 찾을 수 없어요.');
  const shelf = await books(cls.id, student.id).orderBy('updatedAt', 'desc').limit(LIMITS.books).get();
  return {student: {id: student.id, name: String(student.data()?.name || ''), number: Number(student.data()?.number) || 0},
    books: await Promise.all(shelf.docs.map(async doc => {
      const [entries, talk] = await Promise.all([doc.ref.collection('entries').orderBy('date', 'desc').limit(200).get(), doc.ref.collection('berry').orderBy('createdAt', 'desc').limit(60).get()]);
      return {...await toBook(doc), entries: await Promise.all(entries.docs.map(entryWithAudio)), berry: talk.docs.map(berryOf).reverse()};
    }))};
}
async function review(request: Request, classId: string, data: Data) {
  const {cls} = await teacherClass(request, classId);
  const ref = books(cls.id, safeId(data.studentId, '학생')).doc(safeId(data.bookId, '책'));
  const action = data.action, feedback = typeof data.feedback === 'string' ? data.feedback.trim().slice(0, 300) : '';
  if (!['approve', 'revision', 'remove'].includes(String(action))) throw new ApiError(400, '처리 방법을 골라 주세요.');
  await db().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError(404, '책을 찾을 수 없어요.');
    const state: ExhibitState = action === 'approve' ? 'approved' : action === 'revision' ? 'revision' : 'none';
    tx.update(ref, {'exhibit.state': state, 'exhibit.feedback': feedback, 'exhibit.reviewedAt': now(), ...(state === 'none' ? {'exhibit.entryIds': []} : {})});
  });
  return toBook(await ref.get());
}
async function markAlert(request: Request, classId: string, alertId: string) {
  const {cls} = await teacherClass(request, classId);
  await alerts(cls.id).doc(safeId(alertId, '알림')).update({seen: true}).catch(() => undefined);
  return {ok: true};
}

/* ---------- family QR ---------- */
async function publicShelf(token: string): Promise<PublicShelf> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw new ApiError(404, '찾을 수 없는 책장이에요.');
  const share = await shares().doc(token).get();
  if (!share.exists) throw new ApiError(404, '찾을 수 없는 책장이에요.');
  const cls = await db().doc(`classes/${share.data()!.classId}`).get(), settings = readSettings(cls.data()?.readingLog);
  if (!cls.exists || !settings.share || cls.data()?.readingLog?.shareToken !== token) throw new ApiError(404, '지금은 공개하지 않는 책장이에요.');
  const students = await roster(cls.id), shown: PublicShelf['books'] = [];
  const shelves = await Promise.all(students.map(student => books(cls.id, student.id).where('exhibit.state', '==', 'approved').limit(100).get()));
  await Promise.all(students.map(async (student, index) => {
    for (const doc of shelves[index].docs) {
      const data = doc.data() as StoredBook, ids = data.exhibit?.entryIds || [];
      const entries = ids.length ? (await db().getAll(...ids.map(id => doc.ref.collection('entries').doc(id)))).filter(entry => entry.exists).map(entryOf) : [];
      shown.push({id: doc.id, studentName: student.name, title: data.title, author: data.author || '', status: data.status, startedOn: data.startedOn, finishedOn: data.finishedOn ?? null,
        // A photo of a real cover stays private; only the child's own drawing is shown.
        drawingUrl: data.coverKind === 'drawing' ? await coverUrl(data) : null,
        entries: entries.map(({id, date, pageFrom, pageTo, kind, text}) => ({id, date, pageFrom, pageTo, kind, text}))});
    }
  }));
  return {className: String(cls.data()?.name || ''), books: shown.sort((a, b) => a.studentName.localeCompare(b.studentName, 'ko') || a.startedOn.localeCompare(b.startedOn))};
}

/* ---------- router ---------- */
export async function handleReading(request: Request, segments: string[]) {
  try {
    const method = request.method, [area, a, b, c, d] = segments;
    if (method !== 'GET') assertOrigin(request);
    if (area === 'public' && a && method === 'GET') return json(await publicShelf(a));
    if (area === 'teacher' && a) {
      if (method === 'GET' && !b) return json(await overview(request, a));
      if (method === 'PATCH' && b === 'settings') return json(await updateSettings(request, a, await input(request)));
      if (method === 'GET' && b === 'students' && c) return json(await studentDetail(request, a, c));
      if (method === 'POST' && b === 'review') return json({book: await review(request, a, await input(request))});
      if (method === 'POST' && b === 'alerts' && c) return json(await markAlert(request, a, c));
      throw new ApiError(404, '찾을 수 없어요.');
    }
    const scope = await studentScope(request);
    if (area === 'shelf' && method === 'GET') return json(await shelf(scope));
    if (area === 'quotes' && !a && method === 'GET') return json(await allQuotes(scope));
    if (area === 'quotes' && a && method === 'PATCH') return json({quote: await updateQuoteStyle(scope, a, await input(request))});
    if (area === 'quotes' && a && method === 'DELETE') return json(await deleteQuote(scope, a));
    if (area !== 'books') throw new ApiError(404, '찾을 수 없어요.');
    if (!a && method === 'POST') return json({book: await createBook(scope, await input(request))}, 201);
    if (!a) throw new ApiError(404, '찾을 수 없어요.');
    if (!b) {
      if (method === 'GET') return json(await bookDetail(scope, a));
      if (method === 'PATCH') return json({book: await updateBook(scope, a, await input(request))});
      if (method === 'DELETE') return json(await deleteBook(scope, a));
    }
    if (b === 'cover' && !c && method === 'POST') return json(await startCover(request, scope, a, await input(request)));
    if (b === 'cover' && c === 'confirm' && method === 'POST') return json({book: await confirmCover(scope, a, await input(request))});
    if (b === 'entries' && !c && method === 'POST') return json({entry: await saveEntry(scope, a, await input(request))}, 201);
    if (b === 'entries' && c && method === 'PATCH') return json({entry: await saveEntry(scope, a, await input(request), c)});
    if (b === 'entries' && c && method === 'DELETE') return json(await deleteEntry(scope, a, c));
    if (b === 'voice' && !c && method === 'POST') return json(await startVoice(request, scope, a, await input(request)));
    if (b === 'voice' && c && d === 'transcribe' && method === 'POST') return json(await transcribeVoice(scope, a, c));
    if (b === 'quotes' && method === 'POST') return json({quote: await addQuote(scope, a, await input(request))}, 201);
    if (b === 'bookmarks' && method === 'POST') {const mark = bookmarkInput(await input(request)); return json(await setBookmarks(scope, a, marks => [...marks.filter(item => item.page !== mark.page), {...mark, createdAt: now()}].sort((x, y) => x.page - y.page)));}
    if (b === 'bookmarks' && c && method === 'DELETE') {const at = Number(c); return json(await setBookmarks(scope, a, marks => marks.filter(item => item.page !== at)));}
    if (b === 'exhibit' && method === 'POST') return json({book: await requestExhibit(scope, a, await input(request))});
    if (b === 'exhibit' && method === 'DELETE') return json({book: await withdrawExhibit(scope, a)});
    if (b === 'berry' && method === 'POST') {
      if (!scope.settings.berry) throw new ApiError(403, '선생님이 베리 대화를 켜면 쓸 수 있어요.', 'BERRY_OFF');
      const {ref, data} = await ownBook(scope, a);
      return json(await talkToBerry({...scope, bookRef: ref, book: data}, await input(request)));
    }
    throw new ApiError(404, '찾을 수 없어요.');
  } catch (error) {
    if (error instanceof ReadingInputError) return json({error: error.message, code: 'INPUT'}, 400);
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('[reading-log]', error instanceof Error ? error.message : 'unknown');
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'}, 500);
  }
}