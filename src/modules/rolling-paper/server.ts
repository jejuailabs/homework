import 'server-only';
import {createHash, randomUUID} from 'node:crypto';
import {NextResponse} from 'next/server';
import {db} from '@/lib/server/admin';
import {assertOrigin, getContext, type Context} from '@/lib/server/auth';
import {ApiError, id, text} from '@/lib/server/policy';
import {paperOpenFor, paperOpenForOwner} from './access';
import {
  PaperError, TEACHER, isId, noteInput, noteKey, paperSettings, progress, receivedView, statusInput,
  type NoteDoc, type PaperDoc, type Pupil,
} from './policy';

/**
 * 롤링페이퍼 서버. `rollingPapers/{id}`(판), `rollingPaperNotes/{판}_{쓴 사람}_{받는 학생}`(쪽지).
 * 화면과 베리가 같은 문을 쓴다. 학생은 공개 전에는 자기가 쓴 쪽지만, 공개 뒤에는 자기가 받은 쪽지도 본다.
 */
type Data = Record<string, unknown>;
export type PaperRow = PaperDoc & {id: string};
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const papers = () => db().collection('rollingPapers');
const notes = () => db().collection('rollingPaperNotes');
const toRow = (doc: FirebaseFirestore.DocumentSnapshot): PaperRow => ({id: doc.id, ...doc.data() as PaperDoc});

async function body(request: Request): Promise<Data> {
  const raw = await request.text();
  if (raw.length > 20_000) throw new ApiError(413, '내용이 너무 커요.');
  try {const value = JSON.parse(raw || '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) return value;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}
export async function roster(classId: string): Promise<Pupil[]> {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'character', 'disabled').get();
  return snap.docs.filter(doc => !doc.data().disabled)
    .map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? ''), character: String(doc.data().character ?? 'cat')}))
    .sort((a, b) => a.number - b.number);
}
async function notesOf(paperId: string) {
  return (await notes().where('paperId', '==', paperId).get()).docs.map(doc => doc.data() as NoteDoc);
}
const publicPaper = ({ownerUid: _owner, deletedAt: _deleted, ...shown}: PaperRow) => shown;

// ---- 선생님 ----
export async function ownedClass(uid: string, classId: unknown) {
  const doc = await db().doc(`classes/${id(classId, '학급')}`).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid || doc.data()!.adminStatus === 'archived') throw new ApiError(404, '학급을 찾을 수 없어요.', 'NOT_FOUND');
  return {id: doc.id, name: String(doc.data()!.name ?? '')};
}
export async function ownedPaper(uid: string, paperId: unknown): Promise<PaperRow> {
  const doc = await papers().doc(id(paperId, '롤링페이퍼')).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid || doc.data()!.deletedAt) throw new ApiError(404, '롤링페이퍼를 찾을 수 없어요.', 'NOT_FOUND');
  return toRow(doc);
}
/** 한 학급의 롤링페이퍼 목록(쪽지 수 포함). 베리 읽기 도구도 이 함수를 쓴다. */
export async function classPapers(uid: string, classId: unknown) {
  const cls = await ownedClass(uid, classId);
  const [snap, students] = await Promise.all([papers().where('classId', '==', cls.id).get(), roster(cls.id)]);
  const rows = snap.docs.map(toRow).filter(row => row.ownerUid === uid && !row.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const counts = await Promise.all(rows.map(row => notes().where('paperId', '==', row.id).count().get().then(result => result.data().count)));
  return {class: cls, students, papers: rows.map((row, index) => ({...publicPaper(row), noteCount: counts[index]}))};
}
/** 판 하나: 모든 쪽지(쓴 사람 실명 포함, 선생님만), 학생별 진행. */
export async function paperDetail(uid: string, paperId: unknown) {
  const row = await ownedPaper(uid, paperId);
  const [cls, students, all] = await Promise.all([ownedClass(uid, row.classId), roster(row.classId), notesOf(row.id)]);
  const known = new Set([TEACHER, ...students.map(pupil => pupil.id)]);
  return {
    class: cls, paper: publicPaper(row), students, progress: progress(students, all),
    notes: all.filter(note => known.has(note.fromId) && known.has(note.toId) && note.fromId !== note.toId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(note => ({id: noteKey(note.paperId, note.fromId, note.toId), fromId: note.fromId, toId: note.toId, text: note.text, font: note.font, anonymous: note.anonymous, hidden: note.hidden, updatedAt: note.updatedAt})),
  };
}
export async function createPaper(ctx: Pick<Context, 'uid'>, input: Data) {
  const cls = await ownedClass(ctx.uid, input.classId), settings = paperSettings(input, true), stamp = new Date().toISOString();
  // 같은 요청이 두 번 와도(두 번 누르기, 느린 인터넷) 하나만 생긴다.
  const requestId = text(input.requestId ?? randomUUID(), '요청 번호', 100), ref = papers().doc(createHash('sha256').update(`${ctx.uid}:${requestId}`).digest('hex').slice(0, 28));
  const paper: PaperDoc = {ownerUid: ctx.uid, classId: cls.id, title: settings.title!, template: settings.template!, anonymous: settings.anonymous!, status: 'writing', createdAt: stamp, updatedAt: stamp, revealedAt: null, deletedAt: null, version: 1};
  const created = await ref.create({...paper}).then(() => true).catch(error => {if ((error as {code?: unknown}).code === 6) return false; throw error;});
  return {id: ref.id, created};
}
async function updatePaper(ctx: Context, paperId: string, input: Data) {
  const before = await ownedPaper(ctx.uid, paperId), settings = paperSettings(input, false), status = Object.hasOwn(input, 'status') ? statusInput(input.status) : undefined;
  return db().runTransaction(async tx => {
    const ref = papers().doc(before.id), fresh = (await tx.get(ref)).data() as PaperDoc | undefined;
    if (!fresh || fresh.deletedAt) throw new ApiError(404, '롤링페이퍼를 찾을 수 없어요.', 'NOT_FOUND');
    if (Object.hasOwn(input, 'version') && fresh.version !== input.version) throw new ApiError(409, '다른 창에서 먼저 바꿨어요. 새로 불러온 뒤 다시 해 주세요.', 'VERSION');
    const stamp = new Date().toISOString();
    const next = {...settings, ...(status ? {status, revealedAt: status === 'revealed' ? fresh.revealedAt ?? stamp : null} : {}), updatedAt: stamp, version: fresh.version + 1};
    tx.update(ref, next);
    return {id: before.id, version: next.version, status: status ?? fresh.status};
  });
}
async function removePaper(ctx: Context, paperId: string) {
  const row = await ownedPaper(ctx.uid, paperId), stamp = new Date().toISOString();
  await papers().doc(row.id).update({deletedAt: stamp, updatedAt: stamp});
  return {deleted: true};
}
async function teacherNote(ctx: Context, paperId: string, studentId: string, input: Data | null) {
  const row = await ownedPaper(ctx.uid, paperId), students = await roster(row.classId);
  if (!students.some(pupil => pupil.id === studentId)) throw new ApiError(404, '우리 반 학생을 찾을 수 없어요.', 'NOT_FOUND');
  const ref = notes().doc(noteKey(row.id, TEACHER, studentId));
  if (!input) {await ref.delete(); return {deleted: true};}
  const {text: words, font} = noteInput({text: input.text, font: input.font}, false), stamp = new Date().toISOString(), before = (await ref.get()).data() as NoteDoc | undefined;
  await ref.set({paperId: row.id, classId: row.classId, fromId: TEACHER, toId: studentId, text: words, font, anonymous: false, hidden: false, createdAt: before?.createdAt ?? stamp, updatedAt: stamp} satisfies NoteDoc);
  return {saved: true};
}
async function hideNote(ctx: Context, paperId: string, noteId: string, input: Data) {
  const row = await ownedPaper(ctx.uid, paperId);
  if (typeof input.hidden !== 'boolean' || !noteId.startsWith(`${row.id}_`)) throw new ApiError(400, '입력 내용을 확인해 주세요.');
  const ref = notes().doc(id(noteId, '쪽지')), found = (await ref.get()).data() as NoteDoc | undefined;
  if (!found || found.paperId !== row.id) throw new ApiError(404, '쪽지를 찾을 수 없어요.', 'NOT_FOUND');
  await ref.update({hidden: input.hidden});
  return {hidden: input.hidden};
}

// ---- 학생 ----
async function pupilPaper(ctx: Context, paperId: string) {
  const doc = await papers().doc(id(paperId, '롤링페이퍼')).get(), row = doc.exists ? toRow(doc) : null;
  const cls = row && row.classId === ctx.classId && !row.deletedAt ? (await db().doc(`classes/${ctx.classId}`).get()).data() : null;
  if (!row || !cls || cls.ownerUid !== row.ownerUid || !await paperOpenForOwner(row.ownerUid)) throw new ApiError(404, '롤링페이퍼를 찾을 수 없어요.', 'NOT_FOUND');
  return row;
}
async function studentPapers(ctx: Context) {
  const cls = (await db().doc(`classes/${ctx.classId}`).get()).data();
  if (!cls?.ownerUid || !await paperOpenForOwner(String(cls.ownerUid))) return {available: false, papers: []};
  const [snap, students] = await Promise.all([papers().where('classId', '==', ctx.classId).get(), roster(ctx.classId!)]);
  const rows = snap.docs.map(toRow).filter(row => row.ownerUid === cls.ownerUid && !row.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const known = new Set(students.map(pupil => pupil.id));
  const wrote = await Promise.all(rows.map(async row => (await notes().where('paperId', '==', row.id).where('fromId', '==', ctx.studentId).select('toId').get()).docs.filter(doc => known.has(doc.data().toId) && doc.data().toId !== ctx.studentId).length));
  return {available: true, papers: rows.map((row, index) => ({id: row.id, title: row.title, template: row.template, status: row.status, createdAt: row.createdAt, wrote: wrote[index], friends: Math.max(0, students.length - 1)}))};
}
async function studentPaper(ctx: Context, paperId: string) {
  const row = await pupilPaper(ctx, paperId), students = await roster(row.classId), me = students.find(pupil => pupil.id === ctx.studentId);
  if (!me) throw new ApiError(404, '롤링페이퍼를 찾을 수 없어요.', 'NOT_FOUND');
  const written = await notes().where('paperId', '==', row.id).where('fromId', '==', ctx.studentId).get();
  const mine = Object.fromEntries(written.docs.map(doc => doc.data() as NoteDoc).filter(note => note.toId !== me.id).map(note => [note.toId, {text: note.text, font: note.font, anonymous: note.anonymous, hidden: note.hidden}]));
  // 받은 쪽지는 선생님이 공개한 뒤에만 읽는다.
  const received = row.status === 'revealed'
    ? receivedView((await notes().where('paperId', '==', row.id).where('toId', '==', me.id).get()).docs.map(doc => doc.data() as NoteDoc), me.id, students)
    : null;
  return {
    paper: {id: row.id, title: row.title, template: row.template, anonymous: row.anonymous, status: row.status},
    me: {id: me.id, name: me.name, character: me.character}, friends: students.filter(pupil => pupil.id !== me.id).map(({id: friendId, number, name, character}) => ({id: friendId, number, name, character})),
    mine, received,
  };
}
async function writeNote(ctx: Context, paperId: string, toId: string, input: Data | null) {
  const row = await pupilPaper(ctx, paperId);
  if (row.status !== 'writing') throw new ApiError(409, '이 롤링페이퍼는 이미 공개돼서 더 쓸 수 없어요.', 'CLOSED');
  if (!isId(toId) || toId === ctx.studentId) throw new ApiError(400, '쪽지를 받을 친구를 다시 골라 주세요.');
  const students = await roster(row.classId);
  if (!students.some(pupil => pupil.id === toId) || !students.some(pupil => pupil.id === ctx.studentId)) throw new ApiError(404, '우리 반 친구를 찾을 수 없어요.', 'NOT_FOUND');
  const ref = notes().doc(noteKey(row.id, ctx.studentId!, toId));
  if (!input) {await ref.delete(); return {deleted: true};}
  const note = noteInput(input, row.anonymous), stamp = new Date().toISOString(), before = (await ref.get()).data() as NoteDoc | undefined;
  // 선생님이 숨긴 쪽지를 고쳐 써도 숨김은 그대로: 다시 보여 줄지는 선생님이 정한다.
  await ref.set({paperId: row.id, classId: row.classId, fromId: ctx.studentId!, toId, ...note, hidden: before?.hidden ?? false, createdAt: before?.createdAt ?? stamp, updatedAt: stamp} satisfies NoteDoc);
  return {saved: true};
}

export async function handleRollingPaper(request: Request, segments: string[]) {
  try {
    const method = request.method, [head, key, action, target] = segments;
    if (method !== 'GET') assertOrigin(request);
    const ctx = await getContext(request);
    if (ctx.role === 'student') {
      if (head === 'status' && method === 'GET') return json({available: (await studentPapers(ctx)).available});
      if (head !== 'student') throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
      if (!key && method === 'GET') return json(await studentPapers(ctx));
      if (key && !action && method === 'GET') return json(await studentPaper(ctx, key));
      if (key && action === 'notes' && target && method === 'PUT') return json(await writeNote(ctx, key, target, await body(request)));
      if (key && action === 'notes' && target && method === 'DELETE') return json(await writeNote(ctx, key, target, null));
      throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
    }
    const open = await paperOpenFor(ctx.uid, ctx.role);
    if (head === 'status' && method === 'GET') return json({available: open});
    if (!open) throw new ApiError(403, '롤링페이퍼는 아직 열리지 않았어요.', 'PAPER_CLOSED');
    if (head === 'classes' && key && !action && method === 'GET') return json(await classPapers(ctx.uid, key));
    if (head === 'papers') {
      if (!key && method === 'POST') return json(await createPaper(ctx, await body(request)), 201);
      if (key && !action && method === 'GET') return json(await paperDetail(ctx.uid, key));
      if (key && !action && method === 'PATCH') return json(await updatePaper(ctx, key, await body(request)));
      if (key && !action && method === 'DELETE') return json(await removePaper(ctx, key));
      if (key && action === 'teacher' && target && method === 'PUT') return json(await teacherNote(ctx, key, id(target, '학생'), await body(request)));
      if (key && action === 'teacher' && target && method === 'DELETE') return json(await teacherNote(ctx, key, id(target, '학생'), null));
      if (key && action === 'notes' && target && method === 'PATCH') return json(await hideNote(ctx, key, target, await body(request)));
    }
    throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    if (error instanceof PaperError) return json({error: error.message, code: 'INVALID_REQUEST'}, 400);
    console.error('Rolling paper failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
