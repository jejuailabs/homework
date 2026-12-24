import 'server-only';
import {randomBytes} from 'node:crypto';
import {NextResponse} from 'next/server';
import {db} from '@/lib/server/admin';
import {assertOrigin, requireTeacher} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/policy';
import {noticeOpenFor} from '@/modules/class-notice/access';
import {classNotices} from '@/modules/class-notice/server';
import {classList} from '@/modules/student-records/server';
import {NotebookError} from '@/modules/teacher-notebook/policy';
import {isoDate, seoulDate, weekKeyOf} from '@/modules/teacher-workspace/policy';
import {getTimetable, listLessons, prepareWorkspace, saveLessonNote, workspaceOpenFor} from '@/modules/teacher-workspace/server';
import {WorkspaceError} from '@/modules/teacher-workspace/shared';
import {daySlots, schoolDay} from '@/modules/teacher-workspace/timetable-view';
import {DayError, MAX_HOMEWORK, changeColumns, columnsFor, dayPatchInput, homeworkFor, homeworkState, type DayHomework, type DayNotice, type DayStudent, type HomeworkState} from './policy';
import {patchDay, readColumns, readDay, saveColumns} from './store';

/** 교실 하루 API: /api/class-day, /{classId}/{date}, /{classId}/{date}/lesson, /{classId}/columns. Class teacher only. */
const ID = /^[A-Za-z0-9_-]{1,200}$/;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
async function ownClass(uid: string, classId: string | undefined) {
  const doc = classId && ID.test(classId) ? await db().doc(`classes/${classId}`).get() : null;
  if (!doc?.exists || doc.data()?.ownerUid !== uid) throw new DayError('학급을 찾을 수 없어요.', 404, 'NOT_FOUND');
  return {id: doc.id, name: String(doc.data()!.name || '우리 반')};
}
async function roster(classId: string): Promise<DayStudent[]> {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'disabled').limit(300).get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name || '')})).sort((a, b) => a.number - b.number || a.name.localeCompare(b.name, 'ko'));
}
async function body(request: Request) {
  const raw = await request.text();
  if (raw.length > 200_000) throw new DayError('내용이 너무 커요.', 413);
  try {const data = JSON.parse(raw); if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;} catch {}
  throw new DayError('입력 내용을 확인해 주세요.');
}
/** Who handed in what, read live from the homework itself. Nothing is copied into the sheet. */
async function homework(uid: string, classId: string, date: string, students: DayStudent[]): Promise<{list: DayHomework[]; more: number}> {
  const snap = await db().collection('assignments').where('classId', '==', classId).select('ownerUid', 'title', 'createdAt', 'dueAt', 'visibility', 'targetStudentIds').get();
  const day = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? seoulDate(value) : null;
  const tasks = homeworkFor(snap.docs.filter(doc => doc.data().ownerUid === uid).map(doc => {
    const data = doc.data();
    return {id: doc.id, title: String(data.title || '숙제'), createdDay: day(data.createdAt) ?? '', dueDay: day(data.dueAt), hidden: data.visibility === 'hidden', targets: Array.isArray(data.targetStudentIds) ? data.targetStudentIds as string[] : null};
  }), date);
  const list = await Promise.all(tasks.slice(0, MAX_HOMEWORK).map(async task => {
    const sent = new Map((await db().collection('submissions').where('assignmentId', '==', task.id).select('studentId', 'status').get()).docs.map(doc => [String(doc.data().studentId), doc.data().status]));
    const targets = task.targets ? new Set(task.targets) : null;
    const states: Record<string, HomeworkState> = Object.fromEntries(students.filter(student => !targets || targets.has(student.id)).map(student => [student.id, homeworkState(sent.get(student.id))]));
    return {id: task.id, title: task.title, dueToday: !!task.dueDay, states};
  }));
  return {list, more: Math.max(0, tasks.length - MAX_HOMEWORK)};
}
/** null while 알림장 is not open to this teacher. */
async function notices(uid: string, role: string, classId: string, date: string): Promise<DayNotice[] | null> {
  if (!await noticeOpenFor(uid, role)) return null;
  return (await classNotices(uid, classId, date, date)).notices.map(row => ({id: row.id, items: row.items.map(({kind, text}) => ({kind, text})), files: row.files.length, published: row.published, read: row.reads.read, total: row.reads.total}));
}
/** Shared with Berry's reading tool. `notices` is left out there: Berry has its own notice tools. */
export async function loadDay(uid: string, role: string, classIdValue: string, dateValue: unknown, options: {notices?: boolean} = {}) {
  const date = isoDate(dateValue), cls = await ownClass(uid, classIdValue), students = await roster(cls.id);
  const [record, columns, table, log, work, notice] = await Promise.all([
    readDay(uid, cls.id, date), readColumns(uid, cls.id), getTimetable(uid, weekKeyOf(date)), listLessons(uid, date, date), homework(uid, cls.id, date, students),
    // The sheet still opens if the notices cannot be read.
    options.notices === false ? null : notices(uid, role, cls.id, date).catch(error => {console.error('Class day notices failed', (error as {code?: string}).code ?? 'INTERNAL'); return null;}),
  ]);
  const day = schoolDay(date);
  return {class: cls, date, students, record, columns: columnsFor(columns, record), homework: work.list, moreHomework: work.more, notices: notice, slots: day ? daySlots(table.slots, day) : [], entries: log.days[0]?.entries ?? []};
}
export type ClassDay = Awaited<ReturnType<typeof loadDay>>;

export async function handleClassDay(request: Request, segments: string[]) {
  try {
    const method = request.method, [classId, second, third] = segments;
    if (method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request);
    if (!workspaceOpenFor(ctx)) throw new DayError('업무 공간을 사용할 수 없어요.', 403, 'WORKSPACE_DISABLED');
    if (!segments.length && method === 'GET') return json({classes: await classList(ctx)});
    if (segments.length === 2 && second === 'columns' && method === 'POST') {
      const cls = await ownClass(ctx.uid, classId), change = await body(request);
      await prepareWorkspace(ctx.uid);
      return json({columns: await saveColumns(ctx.uid, cls.id, columns => changeColumns(columns, change, () => randomBytes(6).toString('base64url')))});
    }
    if (segments.length === 2 && method === 'GET') return json(await loadDay(ctx.uid, ctx.role, classId, second));
    if (segments.length === 2 && method === 'POST') {
      const date = isoDate(second), cls = await ownClass(ctx.uid, classId), data = await body(request);
      const [students, columns] = await Promise.all([roster(cls.id), readColumns(ctx.uid, cls.id)]);
      const patch = dayPatchInput(data, new Set(students.map(student => student.id)), new Set(columns.map(column => column.id)));
      await prepareWorkspace(ctx.uid);
      return json({record: await patchDay(ctx.uid, cls.id, date, patch)});
    }
    if (segments.length === 3 && third === 'lesson' && method === 'POST') {
      const date = isoDate(second);
      await ownClass(ctx.uid, classId);
      const result = await saveLessonNote(ctx.uid, date, await body(request));
      if ('conflict' in result) throw new DayError('다른 화면에서 수업 메모가 바뀌었어요.', 409, 'TEXT_CHANGED', result.conflict);
      return json(result);
    }
    return json({error: '찾을 수 없어요.', code: 'NOT_FOUND'}, 404);
  } catch (error) {
    if (error instanceof DayError) return json({error: error.message, code: error.code, ...(error.current === undefined ? {} : {current: error.current})}, error.status);
    if (error instanceof ApiError || error instanceof WorkspaceError || error instanceof NotebookError) return json({error: error.message, code: error.code}, error.status);
    console.error('Class day failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
