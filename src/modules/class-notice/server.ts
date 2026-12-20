import 'server-only';
import {createHash, randomUUID} from 'node:crypto';
import {NextResponse} from 'next/server';
import {db} from '@/lib/server/admin';
import {assertOrigin, getContext, type Context} from '@/lib/server/auth';
import {ApiError, id, text} from '@/lib/server/policy';
import {attachmentInfo, downloadUrl} from '@/modules/attachments/server';
import {getTimetable, listCalendar, workspaceOpenForUid} from '@/modules/teacher-workspace/server';
import {WorkspaceError, weekKeyOf} from '@/modules/teacher-workspace/policy';
import {noticeOpenFor, noticeOpenForOwner} from './access';
import {
  MAX_FILES, NoticeError, STUDENT_DAYS, addDays, confirmed, contentChanged, dayInput, eventSuggestions, feedKey, homeworkSuggestions, idsInput, isPublished, itemsInput, nextSchoolDay, publishInput,
  rangeInput, readState, seoulDay, sortNotices, studentSees, timetableSuggestion, type NoticeDoc, type NoticeFile, type Pupil, type Suggestion,
} from './policy';
import {closeShare, createShare, currentShare} from './share';

/**
 * 알림장 서버. `classNotices/{id}`(내용), `classNoticeReads/{알림장}_{학생}`(확인). 화면과 베리가 같은 문을 쓴다.
 * 예약은 저장된 시각으로 거르기만 하므로 정해진 시각에 돌아가는 작업이 없다.
 */
type Data = Record<string, unknown>;
type Row = NoticeDoc & {id: string};
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const notices = () => db().collection('classNotices');
const reads = () => db().collection('classNoticeReads');
const toRow = (doc: FirebaseFirestore.DocumentSnapshot): Row => ({id: doc.id, ...doc.data() as NoticeDoc});

async function body(request: Request): Promise<Data> {
  const raw = await request.text();
  if (raw.length > 60_000) throw new ApiError(413, '내용이 너무 커요.');
  try {const value = JSON.parse(raw || '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) return value;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}
async function feed(classId: string, from: string, to: string): Promise<Row[]> {
  const snap = await notices().where('feed', '>=', feedKey(classId, from)).where('feed', '<=', feedKey(classId, to)).get();
  return snap.docs.map(toRow).filter(row => !row.deletedAt);
}

// ---- 선생님 ----
async function ownedClass(uid: string, classId: unknown) {
  const doc = await db().doc(`classes/${id(classId, '학급')}`).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid || doc.data()!.adminStatus === 'archived') throw new ApiError(404, '학급을 찾을 수 없어요.', 'NOT_FOUND');
  return {id: doc.id, name: String(doc.data()!.name ?? '')};
}
async function roster(classId: string): Promise<Pupil[]> {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'disabled').get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? '')})).sort((a, b) => a.number - b.number);
}
export async function ownedNotice(uid: string, noticeId: unknown): Promise<Row> {
  const doc = await notices().doc(id(noticeId, '알림장')).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid || doc.data()!.deletedAt) throw new ApiError(404, '알림장을 찾을 수 없어요.', 'NOT_FOUND');
  return toRow(doc);
}
async function readsOf(noticeIds: string[]) {
  const map = new Map<string, Map<string, string>>(noticeIds.map(noticeId => [noticeId, new Map()])), chunks: string[][] = [];
  for (let i = 0; i < noticeIds.length; i += 30) chunks.push(noticeIds.slice(i, i + 30));
  const snaps = await Promise.all(chunks.map(chunk => reads().where('noticeId', 'in', chunk).get()));
  for (const doc of snaps.flatMap(snap => snap.docs)) map.get(doc.data().noticeId)?.set(doc.data().studentId, doc.data().at);
  return map;
}
function teacherView(row: Row, students: Pupil[], read: Map<string, string>, now: number) {
  const {ownerUid: _owner, feed: _feed, deletedAt: _deleted, ...shown} = row;
  return {...shown, published: isPublished(row, now), reads: readState(row, students, read)};
}
/** 한 학급의 알림장 목록(확인 현황 포함). 베리 읽기 도구도 이 함수를 쓴다. */
export async function classNotices(uid: string, classId: unknown, from?: unknown, to?: unknown) {
  const cls = await ownedClass(uid, classId), range = rangeInput(from, to), now = Date.now();
  const [rows, students] = await Promise.all([feed(cls.id, range.from, range.to), roster(cls.id)]);
  const own = sortNotices(rows.filter(row => row.ownerUid === uid)), read = await readsOf(own.filter(row => isPublished(row, now)).map(row => row.id));
  return {class: cls, ...range, today: seoulDay(now), students, notices: own.map(row => teacherView(row, students, read.get(row.id) ?? new Map(), now))};
}
/** 자동 채우기 후보: 숙제는 누구나, 시간표와 학교 일정은 업무 공간이 열린 선생님만. 고른 것만 알림장에 들어간다. */
export async function noticeSuggestions(uid: string, role: string, classId: unknown, dateValue?: unknown): Promise<Suggestion[]> {
  const cls = await ownedClass(uid, classId), date = dayInput(dateValue ?? seoulDay(Date.now()));
  const workspace = async (): Promise<Suggestion[]> => {
    if (!await workspaceOpenForUid(uid, role)) return [];
    const next = nextSchoolDay(date);
    const [table, calendar] = await Promise.all([getTimetable(uid, weekKeyOf(next)), listCalendar(uid, next, next, {deadlines: false})]);
    const mine = <T extends {classId?: string | null}>(rows: T[]) => rows.filter(row => !row.classId || row.classId === cls.id);
    return [...timetableSuggestion(mine(table.slots), date), ...eventSuggestions(mine(calendar.events), date)];
  };
  const [tasks, students, extra] = await Promise.all([
    db().collection('assignments').where('classId', '==', cls.id).select('ownerUid', 'title', 'createdAt', 'dueAt', 'visibility', 'targetStudentIds').get(),
    roster(cls.id),
    // 시간표를 못 읽어도 숙제 후보는 보여 준다.
    workspace().catch(error => {console.error('Notice workspace suggestions failed', (error as {code?: string}).code ?? 'INTERNAL'); return [] as Suggestion[];}),
  ]);
  const rows = tasks.docs.filter(doc => doc.data().ownerUid === uid).map(doc => {
    const data = doc.data();
    return {id: doc.id, title: String(data.title ?? ''), createdAt: String(data.createdAt ?? ''), dueAt: (data.dueAt as string | null) ?? null, visibility: data.visibility as string | undefined, targetStudentIds: data.targetStudentIds as string[] | undefined};
  });
  return [...homeworkSuggestions(rows.filter(row => Number.isFinite(Date.parse(row.createdAt))), date, students.length), ...extra];
}
async function targets(classId: string, value: unknown): Promise<string[] | null> {
  if (value === undefined || value === null) return null;
  const ids = idsInput(value, '학생을', 100), known = new Set((await roster(classId)).map(student => student.id));
  if (!ids.length) throw new NoticeError('받을 학생을 골라 주세요.');
  if (ids.some(studentId => !known.has(studentId))) throw new NoticeError('지금 우리 반 학생만 고를 수 있어요.');
  return ids;
}
/** 이미 붙어 있던 파일은 그대로 두고, 새로 붙인 파일만 선생님 것인지 확인한다. */
async function filesFor(uid: string, value: unknown, before: NoticeFile[] = []): Promise<NoticeFile[]> {
  const ids = idsInput(value, `파일은 ${MAX_FILES}개까지예요. 붙인 파일을`, MAX_FILES), kept = new Map(before.map(file => [file.id, file]));
  const added = new Map((await attachmentInfo(uid, ids.filter(fileId => !kept.has(fileId)))).map(file => [file.id, file]));
  return ids.map(fileId => (kept.get(fileId) ?? added.get(fileId))!);
}
async function create(ctx: Context, input: Data) {
  const cls = await ownedClass(ctx.uid, input.classId), now = Date.now(), stamp = new Date(now).toISOString();
  const date = dayInput(input.date ?? seoulDay(now)), items = itemsInput(input.items), publishAt = publishInput(input.publishAt, now);
  const [targetStudentIds, files] = await Promise.all([targets(cls.id, input.targetStudentIds), filesFor(ctx.uid, input.fileIds)]);
  // 같은 요청이 두 번 와도(두 번 누르기, 느린 인터넷) 하나만 생긴다.
  const requestId = text(input.requestId ?? randomUUID(), '요청 번호', 100), ref = notices().doc(createHash('sha256').update(`${ctx.uid}:${requestId}`).digest('hex').slice(0, 28));
  const notice: NoticeDoc = {ownerUid: ctx.uid, classId: cls.id, feed: feedKey(cls.id, date), date, items, files, targetStudentIds, publishAt, createdAt: stamp, updatedAt: stamp, editedAt: null, recheckFrom: null, deletedAt: null, version: 1};
  const created = await ref.create({...notice}).then(() => true).catch(error => {if ((error as {code?: unknown}).code === 6) return false; throw error;});
  return {id: ref.id, created, published: isPublished(notice), publishAt};
}
async function update(ctx: Context, noticeId: string, input: Data) {
  const before = await ownedNotice(ctx.uid, noticeId), now = Date.now();
  const has = (key: string) => Object.hasOwn(input, key);
  const date = has('date') ? dayInput(input.date) : before.date, items = has('items') ? itemsInput(input.items) : before.items;
  const [targetStudentIds, files] = await Promise.all([has('targetStudentIds') ? targets(before.classId, input.targetStudentIds) : before.targetStudentIds, has('fileIds') ? filesFor(ctx.uid, input.fileIds, before.files) : before.files]);
  return db().runTransaction(async tx => {
    const ref = notices().doc(before.id), fresh = (await tx.get(ref)).data() as NoticeDoc | undefined;
    if (!fresh || fresh.deletedAt) throw new ApiError(404, '알림장을 찾을 수 없어요.', 'NOT_FOUND');
    if (fresh.version !== (has('version') ? input.version : before.version)) throw new ApiError(409, '다른 창에서 먼저 고쳤어요. 새로 불러온 뒤 다시 고쳐 주세요.', 'VERSION');
    const stamp = new Date().toISOString(), out = isPublished(fresh, now), changed = contentChanged(fresh, {date, items, files, targetStudentIds});
    const next = {
      date, feed: feedKey(fresh.classId, date), items, files, targetStudentIds, updatedAt: stamp, version: fresh.version + 1,
      // 이미 나간 알림장은 예약으로 되돌리지 않는다. 다시 감추려면 지운다.
      publishAt: out || !has('publishAt') ? fresh.publishAt : publishInput(input.publishAt, now),
      editedAt: out && changed ? stamp : fresh.editedAt, recheckFrom: out && input.recheck === true ? stamp : fresh.recheckFrom,
    };
    tx.update(ref, next);
    return {id: before.id, version: next.version, publishAt: next.publishAt, edited: !!next.editedAt};
  });
}
async function remove(ctx: Context, noticeId: string) {
  const row = await ownedNotice(ctx.uid, noticeId), stamp = new Date().toISOString();
  await notices().doc(row.id).update({deletedAt: stamp, updatedAt: stamp});
  return {deleted: true};
}

// ---- 학생 ----
async function studentNotices(ctx: Context) {
  const cls = (await db().doc(`classes/${ctx.classId}`).get()).data();
  if (!cls?.ownerUid || !await noticeOpenForOwner(String(cls.ownerUid))) return {available: false, today: seoulDay(Date.now()), notices: []};
  const now = Date.now(), today = seoulDay(now), rows = sortNotices((await feed(ctx.classId!, addDays(today, -STUDENT_DAYS), addDays(today, 90))).filter(row => row.ownerUid === cls.ownerUid && studentSees(row, ctx.studentId!, now)));
  const own = rows.length ? await db().getAll(...rows.map(row => reads().doc(`${row.id}_${ctx.studentId}`))) : [];
  return {available: true, today, notices: rows.map((row, index) => ({
    id: row.id, date: row.date, publishAt: row.publishAt, edited: !!row.editedAt, personal: !!row.targetStudentIds, confirmed: confirmed(own[index].data()?.at, row),
    items: row.items, files: row.files,
  }))};
}
async function studentNotice(ctx: Context, noticeId: string): Promise<Row> {
  const doc = await notices().doc(id(noticeId, '알림장')).get(), row = doc.exists ? toRow(doc) : null;
  const cls = row?.classId === ctx.classId ? (await db().doc(`classes/${ctx.classId}`).get()).data() : null;
  if (!row || !cls || cls.ownerUid !== row.ownerUid || !studentSees(row, ctx.studentId!) || !await noticeOpenForOwner(row.ownerUid)) throw new ApiError(404, '알림장을 찾을 수 없어요.', 'NOT_FOUND');
  return row;
}
async function confirm(ctx: Context, noticeId: string) {
  const row = await studentNotice(ctx, noticeId), ref = reads().doc(`${row.id}_${ctx.studentId}`), before = (await ref.get()).data()?.at;
  if (!confirmed(before, row)) await ref.set({noticeId: row.id, classId: row.classId, studentId: ctx.studentId, at: new Date().toISOString()});
  return {confirmed: true};
}
async function file(row: Row, fileId: string) {
  if (!row.files.some(item => item.id === fileId)) throw new ApiError(404, '파일을 찾을 수 없어요.', 'NOT_FOUND');
  return NextResponse.redirect(await downloadUrl(row.ownerUid, fileId), {status: 302, headers: {'Cache-Control': 'private, no-store'}});
}

export async function handleClassNotice(request: Request, segments: string[]) {
  try {
    const method = request.method, [head, key, action] = segments, params = new URL(request.url).searchParams;
    if (method !== 'GET') assertOrigin(request);
    const ctx = await getContext(request);
    if (ctx.role === 'student') {
      if (head === 'student' && !key && method === 'GET') return json(await studentNotices(ctx));
      if (head === 'student' && key && action === 'confirm' && method === 'POST') return json(await confirm(ctx, key));
      if (head === 'files' && key && action && method === 'GET') return await file(await studentNotice(ctx, key), action);
      throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
    }
    const open = await noticeOpenFor(ctx.uid, ctx.role);
    if (head === 'status' && method === 'GET') return json({available: open});
    if (!open) throw new ApiError(403, '알림장은 아직 열리지 않았어요.', 'NOTICE_CLOSED');
    if (head === 'classes' && key) {
      if (!action && method === 'GET') {
        const [list, share] = await Promise.all([classNotices(ctx.uid, key, params.get('from'), params.get('to')), currentShare(id(key, '학급'), ctx.uid)]);
        return json({...list, share});
      }
      if (action === 'suggestions' && method === 'GET') return json({suggestions: await noticeSuggestions(ctx.uid, ctx.role, key, params.get('date') ?? undefined)});
      if (action === 'share' && method === 'POST') return json({share: await createShare((await ownedClass(ctx.uid, key)).id, ctx.uid, (await body(request)).days)}, 201);
      if (action === 'share' && method === 'DELETE') {await closeShare((await ownedClass(ctx.uid, key)).id); return json({share: null});}
    }
    if (head === 'notices') {
      if (!key && method === 'POST') return json(await create(ctx, await body(request)), 201);
      if (key && !action && method === 'PATCH') return json(await update(ctx, key, await body(request)));
      if (key && !action && method === 'DELETE') return json(await remove(ctx, key));
    }
    if (head === 'files' && key && action && method === 'GET') return await file(await ownedNotice(ctx.uid, key), action);
    throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    if (error instanceof NoticeError || error instanceof WorkspaceError) return json({error: error.message, code: 'INVALID_REQUEST'}, 400);
    console.error('Class notice failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
