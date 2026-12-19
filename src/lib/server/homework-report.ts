import 'server-only';
import {NextResponse} from 'next/server';
import {db} from './admin';
import {getContext, type Context} from './auth';
import {ApiError, canManageClass, id} from './policy';
import {buildHomeworkReport, homeworkPeriod, seoulDay, type HomeworkReport, type HomeworkReportInput} from '../homework-report';

/**
 * Homework report, read only: GET /api/homework-report.
 * A teacher asks for one of their classes (`classId`); a student always gets their own record, whatever is in the URL.
 * Only titles, times and states are read — never an answer, a file or feedback.
 */
type Period = {from: string; to: string};
type Submission = FirebaseFirestore.DocumentData & {id: string; assignmentId: string; studentId: string};
const READ_LIMIT = 20_000;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const submissionFields = ['classId', 'assignmentId', 'studentId', 'status', 'submittedAt', 'attemptNumber'] as const;
const asSubmission = (doc: FirebaseFirestore.QueryDocumentSnapshot) => ({...doc.data(), id: doc.id}) as Submission;

async function classAssignments(classId: string, period: Period) {
  const snap = await db().collection('assignments').where('classId', '==', classId).select('classId', 'title', 'createdAt', 'dueAt', 'visibility', 'targetStudentIds', 'submittedCount').get();
  return snap.docs.filter(doc => {const day = seoulDay(doc.data().createdAt); return !!day && day >= period.from && day <= period.to;}).map(doc => {
    const row = doc.data();
    return {id: doc.id, title: String(row.title ?? ''), createdAt: String(row.createdAt), dueAt: typeof row.dueAt === 'string' ? row.dueAt : null, archived: row.visibility === 'hidden', targetStudentIds: (Array.isArray(row.targetStudentIds) ? row.targetStudentIds : []) as string[], submittedCount: Number(row.submittedCount) || 0};
  });
}
/**
 * `submittedAt` moves when work is sent again after "다시 하기", so those few rows look up their earliest attempt.
 * A failed lookup keeps the time we have rather than failing the whole report.
 */
async function withFirstTimes(rows: Submission[]): Promise<HomeworkReportInput['submissions']> {
  const first = new Map<string, string>(), again = rows.filter(row => Number(row.attemptNumber) > 1);
  for (let offset = 0; offset < again.length; offset += 30) await Promise.all(again.slice(offset, offset + 30).map(async row => {
    const attempts = await db().collection(`submissions/${row.id}/attempts`).select('submittedAt').get().catch(() => null);
    const times = (attempts?.docs ?? []).map(doc => doc.data().submittedAt).filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))).sort();
    if (times.length) first.set(row.id, times[0]);
  }));
  return rows.map(row => {
    const own = typeof row.submittedAt === 'string' ? row.submittedAt : null, earliest = first.get(row.id);
    return {assignmentId: row.assignmentId, studentId: row.studentId, status: String(row.status ?? ''), firstAt: earliest && (!own || earliest < own) ? earliest : own};
  });
}

/** The caller has already checked that this class belongs to the teacher. */
export async function classHomeworkReport(classId: string, period: Period): Promise<HomeworkReport> {
  const [roster, assignments, sent] = await Promise.all([
    db().collection(`classes/${classId}/students`).select('name', 'number', 'disabled').get(),
    classAssignments(classId, period),
    db().collection('submissions').where('classId', '==', classId).select(...submissionFields).limit(READ_LIMIT + 1).get(),
  ]);
  // Wrong numbers are worse than none.
  if (sent.size > READ_LIMIT) throw new ApiError(413, '학급 기록이 많아 리포트를 만들 수 없어요. 관리자에게 알려 주세요.', 'REPORT_TOO_LARGE');
  const wanted = new Set(assignments.map(task => task.id));
  return buildHomeworkReport({
    ...period, now: new Date().toISOString(), assignments,
    roster: roster.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? '')})),
    submissions: await withFirstTimes(sent.docs.map(asSubmission).filter(row => wanted.has(row.assignmentId))),
  });
}

async function ownHomeworkReport(ctx: Context, period: Period) {
  const classId = ctx.classId!, studentId = ctx.studentId!;
  const [pupil, assignments, sent] = await Promise.all([
    db().doc(`classes/${classId}/students/${studentId}`).get(),
    classAssignments(classId, period),
    db().collection('submissions').where('studentId', '==', studentId).select(...submissionFields).get(),
  ]);
  const mine = assignments.filter(task => task.targetStudentIds.includes(studentId)), wanted = new Set(mine.map(task => task.id));
  // A roster of one: no classmate, class average or rank can reach this response.
  return buildHomeworkReport({
    ...period, now: new Date().toISOString(), assignments: mine,
    roster: [{id: studentId, number: Number(pupil.data()?.number) || 0, name: String(pupil.data()?.name ?? '')}],
    submissions: await withFirstTimes(sent.docs.map(asSubmission).filter(row => row.classId === classId && wanted.has(row.assignmentId))),
  });
}

export async function homeworkReport(request: Request) {
  try {
    const ctx = await getContext(request), params = new URL(request.url).searchParams, period = homeworkPeriod(params.get('from'), params.get('to'));
    if (!period) throw new ApiError(400, '시작일과 종료일을 확인해 주세요.', 'REPORT_PERIOD');
    if (ctx.role === 'student') return json({report: await ownHomeworkReport(ctx, period)});
    const classId = id(params.get('classId'), '학급'), classroom = await db().doc(`classes/${classId}`).get();
    if (!classroom.exists) throw new ApiError(404, '학급을 찾을 수 없어요.', 'NOT_FOUND');
    if (!canManageClass(ctx.role, ctx.uid, classroom.data()?.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
    return json({className: String(classroom.data()?.name ?? ''), report: await classHomeworkReport(classId, period)});
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('Homework report failed', (error as {code?: string}).code ?? 'INTERNAL');
    return json({error: '리포트를 불러오지 못했어요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
