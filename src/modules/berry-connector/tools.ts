import 'server-only';
import {db} from '@/lib/server/admin';
import {openBody} from '@/modules/teacher-notebook/vault';
import {NotebookError} from '@/modules/teacher-notebook/policy';
import {NOTEBOOK_TAG_LABELS, type NotebookTag} from '@/modules/teacher-notebook/types';
import {classHomeworkReport} from '@/lib/server/homework-report';
import {BerryError, MAX_TOOL_RESULT_ITEMS, alias, boundedInt, isoDate, maskNames, safeId, seoulTime, studentHomework, studentLabel, submissionTimes, toolAllowed, STUDENT_HOMEWORK_STATES, type StudentHomeworkState} from './policy';
import {WORKSPACE_TOOLS, callWorkspaceTool} from './workspace-tools';
import {CLASSROOM_TOOLS, callClassroomTool, menuFlags} from './classroom-tools';
import {buildCatalog, flatCatalog} from './catalog';
import {MANAGE_TOOLS} from './manage-tools';
import {CURRICULUM_TOOLS, CURRICULUM_TOOL_NAMES, callCurriculumTool} from '@/modules/curriculum/berry-tools';
import {curriculumAvailableFor} from '@/modules/curriculum/server';
import {NOTICE_TOOLS, NOTICE_TOOL_NAMES, callNoticeTool} from '@/modules/class-notice/berry-tools';
import {noticeOpenFor} from '@/modules/class-notice/access';
import {PAPER_TOOLS, PAPER_TOOL_NAMES, callPaperTool} from '@/modules/rolling-paper/berry-tools';
import {paperOpenFor} from '@/modules/rolling-paper/access';
import {COLORING_TOOLS, COLORING_TOOL_NAMES, callColoringTool} from '@/modules/coloring/berry-tools';
import {coloringOpen} from '@/modules/coloring/server';
import {ASSIGNMENT_KINDS, ASSIGNMENT_ORDERS, findAssignments} from '@/lib/assignment-finder';
import type {BearerContext, McpTool} from './types';

type Data = Record<string, any>;
type Student = {id: string; number: number; name: string};
const assignmentFields = ['classId', 'className', 'title', 'submissionType', 'dueAt', 'createdAt', 'targetStudentIds', 'targetCount', 'submittedCount', 'reviewedCount', 'visibility'] as const;

/** Tool catalog exposed through tools/list. Writes only preview; confirm_write saves (see workspace-tools.ts). */
export const TOOLS: McpTool[] = [
  {name: 'list_classes', scope: 'classes:read', description: '선생님이 운영하는 학급 목록(이름·학년·학년도·학생 수)을 돌려줍니다.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
  {name: 'get_roster', scope: 'classes:read', description: '학급 명단을 번호 순으로 돌려줍니다. 기본은 "학생 07" 같은 가명이며, 실명 권한이 있는 연결에서 reveal_names=true일 때만 이름을 돌려줍니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, reveal_names: {type: 'boolean', description: '실명 반환. names 권한이 있어야 동작합니다.'}}, required: ['class_id'], additionalProperties: false}},
  {name: 'list_assignments', scope: 'homework:read', description: '숙제 목록과 제출·검사 집계, 제출 방식(submissionType), 전시실·보드 자동 연동 여부(syncExhibition·syncBoard)를 돌려줍니다. 제출 방식·연동·제목·설명·마감은 manage_homework edit로 고칩니다. 숙제 메뉴 목록과 같은 조건으로 찾습니다: status=open이면 마감 전 또는 마감 없는 숙제만, all이면 전체(숨긴 숙제 제외), type은 종류(image·text·video·legacy), query는 제목 낱말(띄어쓰기로 여러 개), order는 new(최신순, 기본)·old(오래된순)·due(마감 가까운 순)입니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, status: {type: 'string', enum: ['open', 'all']}, type: {type: 'string', enum: ['image', 'text', 'video', 'legacy']}, query: {type: 'string', maxLength: 80}, order: {type: 'string', enum: ['new', 'old', 'due']}, limit: {type: 'integer', minimum: 1, maximum: 100}}, additionalProperties: false}},
  {name: 'get_missing_submissions', scope: 'homework:read', description: '특정 숙제(assignment_id) 또는 특정 마감일(due_date, YYYY-MM-DD)의 미제출 학생을 돌려줍니다. 학생이 검사 전에 스스로 지운 제출도 미제출로 나옵니다. 제출물 내용은 읽지 않습니다.', inputSchema: {type: 'object', properties: {assignment_id: {type: 'string'}, due_date: {type: 'string', description: 'YYYY-MM-DD (Asia/Seoul)'}, reveal_names: {type: 'boolean'}}, additionalProperties: false}},
  {name: 'get_submission_times', scope: 'homework:read', description: '숙제 하나(assignment_id)에서 학생별 제출 시각(submittedAt, 처음 낸 때), 고친 시각(editedAt), 검사한 시각(reviewedAt), 몇 번째 제출인지(attemptNumber), 상태(missing 미제출·waiting_review 검사 대기·done 검사 완료·revision 다시 하기), 마감 뒤 제출(late, lateMinutes)을 돌려줍니다. 시각은 모두 한국 시간(YYYY-MM-DD HH:mm)입니다. student_number로 한 학생만, state로 상태별로 거를 수 있습니다. "누가 언제 냈어?", "늦게 낸 학생", "몇 시에 냈어?"에 씁니다. assignment_id는 list_assignments(query로 제목 검색)에서 찾습니다. 제출물 내용은 읽지 않습니다.', inputSchema: {type: 'object', properties: {assignment_id: {type: 'string'}, student_number: {type: 'integer', minimum: 1, maximum: 999}, state: {type: 'string', enum: ['missing', 'waiting_review', 'done', 'revision', 'late']}, reveal_names: {type: 'boolean'}}, required: ['assignment_id'], additionalProperties: false}},
  {name: 'get_student_homework', scope: 'homework:read', description: '학생별 숙제 현황을 한 번에 돌려줍니다: 학생마다 대상 숙제 전부의 상태(missing 미제출·waiting_review 검사 대기·done 검사 완료·revision 다시 하기), 마감 뒤 제출(late), 선생님이 남긴 피드백 글(feedback)과 상태별 개수(counts). 조건이 둘 이상 겹치는 질문은 반드시 이 도구의 거름 조건으로 답합니다: all은 그 상태가 하나 이상씩 모두 있는 학생만, none은 그 상태가 하나도 없는 학생만 남깁니다. 예: "안 냈으면서 검사 대기도 있는 학생" → all=[missing, waiting_review], "다 낸 학생" → none=[missing], "피드백 받은 제출" → all=[feedback]. student_number로 한 학생, assignment_status=open이면 마감 전·마감 없는 숙제만(기본 all, 숨긴 숙제 제외). 결과 학생 수(matched)를 그대로 말하고 목록을 줄이지 않습니다. 제출물 글·사진·영상은 읽지 않습니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, student_number: {type: 'integer', minimum: 1, maximum: 999}, all: {type: 'array', items: {type: 'string', enum: [...STUDENT_HOMEWORK_STATES]}}, none: {type: 'array', items: {type: 'string', enum: [...STUDENT_HOMEWORK_STATES]}}, assignment_status: {type: 'string', enum: ['open', 'all']}, reveal_names: {type: 'boolean'}}, additionalProperties: false}},
  {name: 'get_homework_report', scope: 'homework:read', description: '기간을 정해 학급 숙제 리포트 숫자를 돌려줍니다: 학급과 학생별 완료율(rate %), 낸 수(submitted)/받은 수(total), 늦게 냄(late), 마감 지나 안 냄(missing), 아직(open), 숙제가 나온 때부터 처음 낼 때까지 걸린 시간의 중앙값(medianHours), 주로 내는 시각(usualHour, 0~23시), 주·월별 흐름(trend), 챙겨 볼 학생(watch). 숨긴 숙제도 셉니다. "이번 학기 완료율", "숙제를 몇 시간 만에 내?", "요즘 숙제를 잘 안 내는 학생", "○번 상담용 숙제 기록"에 씁니다. student_number로 한 학생을 고르면 숙제별 제출 시각까지 나옵니다. from·to는 숙제가 나온 날(YYYY-MM-DD, 한국 날짜)입니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, from: {type: 'string', description: 'YYYY-MM-DD'}, to: {type: 'string', description: 'YYYY-MM-DD'}, student_number: {type: 'integer', minimum: 1, maximum: 999}, reveal_names: {type: 'boolean'}}, required: ['class_id', 'from', 'to'], additionalProperties: false}},
  {name: 'get_review_queue', scope: 'homework:read', description: '검사(확인)를 기다리는 제출이 있는 숙제와 건수를 돌려줍니다. 학생은 검사 전까지 제출을 고치거나 지울 수 있어 건수가 줄어들 수 있습니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}}, additionalProperties: false}},
  {name: 'list_deadlines', scope: 'homework:read', description: '앞으로 days일 안에 마감되는 숙제를 마감 순으로 돌려줍니다.', inputSchema: {type: 'object', properties: {days: {type: 'integer', minimum: 1, maximum: 60}}, additionalProperties: false}},
  {name: 'search_notebook', scope: 'notebook:read', description: '교무수첩 관찰 기록을 기간·학급·학생 번호·검색어로 찾습니다. 상담·건강·가정 등 민감 기록은 항상 제외되며, 본문은 300자까지만 돌려줍니다.', inputSchema: {type: 'object', properties: {from: {type: 'string', description: 'YYYY-MM-DD'}, to: {type: 'string', description: 'YYYY-MM-DD'}, class_id: {type: 'string'}, student_number: {type: 'integer', minimum: 1, maximum: 999}, query: {type: 'string', maxLength: 100}, reveal_names: {type: 'boolean'}, limit: {type: 'integer', minimum: 1, maximum: 100}}, required: ['from', 'to'], additionalProperties: false}},
  ...CLASSROOM_TOOLS,
  ...WORKSPACE_TOOLS,
  ...MANAGE_TOOLS,
  ...CURRICULUM_TOOLS,
  ...NOTICE_TOOLS,
  ...PAPER_TOOLS,
  ...COLORING_TOOLS,
];

/** Tools this connection may see: its scopes, plus the curriculum, class notice and rolling paper menus only for teachers they are opened to (hidden pilots). */
export async function visibleTools(ctx: BearerContext) {
  const [curriculum, notice, paper] = await Promise.all([curriculumAvailableFor(ctx.uid, ctx.role).catch(() => false), noticeOpenFor(ctx.uid, ctx.role).catch(() => false), paperOpenFor(ctx.uid, ctx.role).catch(() => false)]);
  return TOOLS.filter(tool => toolAllowed(tool, ctx.scopes) && (curriculum || !CURRICULUM_TOOL_NAMES.has(tool.name)) && (notice || !NOTICE_TOOL_NAMES.has(tool.name)) && (paper || !PAPER_TOOL_NAMES.has(tool.name)) && (coloringOpen() || !COLORING_TOOL_NAMES.has(tool.name)));
}

const seoulDate = (iso: string) => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(iso));
async function ownedClasses(uid: string) {
  const snap = await db().collection('classes').where('ownerUid', '==', uid).select('name', 'grade', 'year', 'studentCount', 'adminStatus').get();
  return snap.docs.filter(doc => doc.data().adminStatus !== 'archived').map(doc => ({id: doc.id, name: String(doc.data().name ?? ''), grade: String(doc.data().grade ?? ''), year: Number(doc.data().year) || null, studentCount: Number(doc.data().studentCount) || 0})).sort((a, b) => a.name.localeCompare(b.name));
}
async function ownedClass(uid: string, classId: unknown) {
  const doc = await db().doc(`classes/${safeId(classId, '학급')}`).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid) throw new BerryError('이 학급을 찾을 수 없어요.', 404, 'not_found');
  return {id: doc.id, name: String(doc.data()!.name ?? '')};
}
async function roster(classId: string): Promise<Student[]> {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'disabled').get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? '')})).sort((a, b) => a.number - b.number);
}
async function ownedAssignments(uid: string, classId?: string) {
  const base = db().collection('assignments'), query = classId ? base.where('classId', '==', classId) : base.where('ownerUid', '==', uid);
  const snap = await query.select(...assignmentFields).get();
  return snap.docs.map(doc => ({id: doc.id, ...doc.data()} as Data)).filter(task => task.visibility !== 'hidden');
}
const assignmentView = (task: Data) => ({id: task.id, classId: task.classId, className: task.className ?? '', title: task.title, submissionType: task.submissionType ?? 'legacy', dueAt: task.dueAt ?? null, createdAt: task.createdAt, targetCount: task.targetCount ?? 0, submittedCount: task.submittedCount ?? 0, reviewedCount: task.reviewedCount ?? 0, pendingReview: Math.max((task.submittedCount ?? 0) - (task.reviewedCount ?? 0), 0), syncExhibition: !!task.sync?.exhibitionId, syncBoard: !!task.sync?.boardId, link: `/teacher/homework?classId=${task.classId}&assignmentId=${task.id}`});

/** Same finder as the 숙제 menu (kind, title words, order); hidden homework is already left out by ownedAssignments. */
function assignmentsMatching(tasks: Data[], args: Data) {
  if (args.type !== undefined && !(ASSIGNMENT_KINDS as readonly unknown[]).includes(args.type)) throw new BerryError('type은 image·text·video·legacy 중 하나예요.');
  if (args.order !== undefined && !(ASSIGNMENT_ORDERS as readonly unknown[]).includes(args.order)) throw new BerryError('order는 new·old·due 중 하나예요.');
  if (args.query !== undefined && typeof args.query !== 'string') throw new BerryError('query는 글자로 주세요.');
  return findAssignments(tasks, {kind: args.type, query: args.query, order: args.order});
}

async function missingFor(task: Data, students: Student[], ctx: BearerContext, reveal: unknown) {
  const snap = await db().collection('submissions').where('assignmentId', '==', task.id).select('studentId', 'status').get();
  const submitted = new Set(snap.docs.map(doc => doc.data().studentId as string));
  const targets = new Set((task.targetStudentIds ?? []) as string[]);
  const missing = students.filter(student => targets.has(student.id) && !submitted.has(student.id));
  return {assignment: assignmentView(task), missingCount: missing.length, missing: missing.map(student => ({number: student.number, label: studentLabel(student, ctx.scopes, reveal)}))};
}

export async function callTool(name: string, args: Data, ctx: BearerContext) {
  const tool = TOOLS.find(tool => tool.name === name);
  if (!tool) throw new BerryError(`알 수 없는 도구예요: ${name}`, 404, 'not_found');
  if (!toolAllowed(tool, ctx.scopes)) throw new BerryError(`이 도구에는 ${[tool.scope].flat().join(' 또는 ')} 권한이 필요해요.`, 403, 'insufficient_scope');
  if (name === 'get_catalog') {
    // Built from the tools this connection may use, so the table never lists something the client cannot call.
    const usable = await visibleTools(ctx), tree = buildCatalog(usable, menuFlags());
    // A client that walks the tree asks for it; one that does not gets the same content flattened, as it always read it.
    const catalog = args.tree === true ? tree : flatCatalog(tree, usable);
    return typeof args.known_version === 'string' && args.known_version === catalog.version ? {version: catalog.version, unchanged: true} : catalog;
  }
  if (CURRICULUM_TOOL_NAMES.has(name)) return callCurriculumTool(name, args, ctx);
  if (NOTICE_TOOLS.includes(tool)) return callNoticeTool(name, args, ctx);
  if (PAPER_TOOLS.includes(tool)) return callPaperTool(name, args, ctx);
  if (COLORING_TOOLS.includes(tool)) return callColoringTool(name, args, ctx);
  if (CLASSROOM_TOOLS.includes(tool)) return callClassroomTool(name, args, ctx);
  if (WORKSPACE_TOOLS.includes(tool) || MANAGE_TOOLS.includes(tool)) return callWorkspaceTool(name, args, ctx);
  switch (name) {
    case 'list_classes': return {classes: await ownedClasses(ctx.uid)};
    case 'get_roster': {
      const cls = await ownedClass(ctx.uid, args.class_id), students = await roster(cls.id);
      return {class: cls, students: students.map(student => ({number: student.number, label: studentLabel(student, ctx.scopes, args.reveal_names)})), pseudonymized: !(args.reveal_names === true && ctx.scopes.includes('names'))};
    }
    case 'list_assignments': {
      const classId = args.class_id === undefined ? undefined : (await ownedClass(ctx.uid, args.class_id)).id;
      const limit = boundedInt(args.limit, 30, 1, 100, 'limit'), status = args.status === 'all' ? 'all' : 'open', nowMs = Date.now();
      const tasks = assignmentsMatching(await ownedAssignments(ctx.uid, classId), args).filter(task => status === 'all' || !task.dueAt || Date.parse(task.dueAt) >= nowMs);
      return {assignments: tasks.slice(0, limit).map(assignmentView), total: tasks.length};
    }
    case 'get_missing_submissions': {
      if (args.assignment_id !== undefined) {
        const doc = await db().doc(`assignments/${safeId(args.assignment_id, '숙제')}`).get();
        if (!doc.exists || doc.data()!.ownerUid !== ctx.uid) throw new BerryError('이 숙제를 찾을 수 없어요.', 404, 'not_found');
        const task = {id: doc.id, ...doc.data()} as Data;
        return await missingFor(task, await roster(task.classId), ctx, args.reveal_names);
      }
      const date = isoDate(args.due_date, 'due_date');
      const tasks = (await ownedAssignments(ctx.uid)).filter(task => task.dueAt && seoulDate(task.dueAt) === date).slice(0, 20);
      const rosters = new Map<string, Student[]>();
      for (const task of tasks) if (!rosters.has(task.classId)) rosters.set(task.classId, await roster(task.classId));
      return {date, assignments: await Promise.all(tasks.map(task => missingFor(task, rosters.get(task.classId)!, ctx, args.reveal_names)))};
    }
    case 'get_submission_times': {
      const doc = await db().doc(`assignments/${safeId(args.assignment_id, '숙제')}`).get();
      if (!doc.exists || doc.data()!.ownerUid !== ctx.uid) throw new BerryError('이 숙제를 찾을 수 없어요.', 404, 'not_found');
      const task = {id: doc.id, ...doc.data()} as Data;
      const number = args.student_number === undefined ? null : boundedInt(args.student_number, 0, 1, 999, 'student_number');
      const states = ['missing', 'waiting_review', 'done', 'revision', 'late'];
      if (args.state !== undefined && !states.includes(args.state)) throw new BerryError(`state는 ${states.join('·')} 중 하나예요.`);
      const [students, snap] = await Promise.all([roster(task.classId), db().collection('submissions').where('assignmentId', '==', task.id).select('studentId', 'status', 'submittedAt', 'editedAt', 'reviewedAt', 'attemptNumber', 'feedback').get()]);
      const all = submissionTimes(students, (task.targetStudentIds ?? []) as string[], snap.docs.map(row => row.data()), task.dueAt);
      if (number !== null && !all.some(row => row.number === number)) throw new BerryError(`${number}번 학생은 이 숙제 대상이 아니에요.`, 404, 'not_found');
      const picked = all.filter(row => (number === null || row.number === number) && (args.state === undefined || (args.state === 'late' ? row.late : row.state === args.state)));
      const byId = new Map(students.map(student => [student.id, student])), feedbackOf = new Map(snap.docs.map(row => [String(row.data().studentId), row.data().feedback]));
      const shownFeedback = (studentId: string) => {const text = feedbackOf.get(studentId); return typeof text === 'string' && text.trim() ? clip(args.reveal_names === true && ctx.scopes.includes('names') ? text.trim() : maskNames(text.trim(), students)) : null;};
      return {assignment: {...assignmentView(task), dueAtSeoul: seoulTime(task.dueAt)}, timezone: 'Asia/Seoul', summary: {target: all.length, submitted: all.filter(row => row.state !== 'missing').length, missing: all.filter(row => row.state === 'missing').length, late: all.filter(row => row.late).length}, students: picked.slice(0, MAX_TOOL_RESULT_ITEMS).map(row => ({number: row.number, label: studentLabel(byId.get(row.studentId)!, ctx.scopes, args.reveal_names), state: row.state, submittedAt: seoulTime(row.submittedAt), editedAt: seoulTime(row.editedAt), reviewedAt: seoulTime(row.reviewedAt), attemptNumber: row.attemptNumber, late: row.late, lateMinutes: row.lateMinutes, feedback: row.state === 'missing' ? null : shownFeedback(row.studentId)}))};
    }
    case 'get_student_homework': return await studentHomeworkTool(args, ctx);
    case 'get_homework_report': {
      const cls = await ownedClass(ctx.uid, args.class_id), from = isoDate(args.from, 'from'), to = isoDate(args.to, 'to');
      if (to < from) throw new BerryError('시작일이 종료일보다 늦어요.');
      const number = args.student_number === undefined ? null : boundedInt(args.student_number, 0, 1, 999, 'student_number');
      const report = await classHomeworkReport(cls.id, {from, to}), students = report.students.filter(row => number === null || row.number === number);
      if (number !== null && !students.length) throw new BerryError(`${number}번 학생을 찾을 수 없어요.`, 404, 'not_found');
      const label = (student: Student) => studentLabel(student, ctx.scopes, args.reveal_names), numberOf = new Map(report.students.map(row => [row.id, row]));
      return {
        class: cls, from, to, timezone: 'Asia/Seoul', homeworkCount: report.homework.length, homeworkWithDeadline: report.withDeadline, summary: number === null ? report.counts : undefined, trend: number === null ? report.trend : undefined,
        students: students.slice(0, MAX_TOOL_RESULT_ITEMS).map(row => ({number: row.number, label: label(row), ...row.counts, usualHour: row.usualHour, ...(number === null ? {} : {trend: row.trend, recentHomework: row.cells.slice(-MAX_TOOL_RESULT_ITEMS).reverse().map(cell => ({title: report.homework[cell.task].title, givenAt: seoulTime(report.homework[cell.task].createdAt), dueAt: seoulTime(report.homework[cell.task].dueAt), state: cell.state, review: cell.review, firstSubmittedAt: seoulTime(cell.at), hours: cell.hours}))})})),
        watch: report.watch.filter(row => number === null || numberOf.get(row.id)!.number === number).map(row => ({number: numberOf.get(row.id)!.number, label: label(numberOf.get(row.id)!), recentRate: row.recentRate, earlierRate: row.earlierRate, recentSubmitted: row.recentSubmitted, recentTotal: row.recentTotal})),
        link: `/teacher/homework/report?classId=${cls.id}`,
        note: '걸린 시간은 숙제가 나온 때부터 처음 낸 때까지이며 숙제를 한 시간이 아닙니다. 마감일이 없는 숙제는 late·missing으로 세지 않습니다.',
      };
    }
    case 'get_review_queue': {
      const classId = args.class_id === undefined ? undefined : (await ownedClass(ctx.uid, args.class_id)).id;
      const tasks = (await ownedAssignments(ctx.uid, classId)).map(assignmentView).filter(task => task.pendingReview > 0).sort((a, b) => b.pendingReview - a.pendingReview);
      return {queue: tasks.slice(0, MAX_TOOL_RESULT_ITEMS), totalPending: tasks.reduce((sum, task) => sum + task.pendingReview, 0)};
    }
    case 'list_deadlines': {
      const days = boundedInt(args.days, 7, 1, 60, 'days'), nowMs = Date.now(), until = nowMs + days * 86_400_000;
      const tasks = (await ownedAssignments(ctx.uid)).filter(task => task.dueAt && Date.parse(task.dueAt) >= nowMs && Date.parse(task.dueAt) <= until).map(assignmentView).sort((a, b) => String(a.dueAt).localeCompare(String(b.dueAt)));
      return {days, deadlines: tasks.slice(0, MAX_TOOL_RESULT_ITEMS)};
    }
    case 'search_notebook': return await searchNotebook(args, ctx);
  }
  throw new BerryError(`알 수 없는 도구예요: ${name}`, 404, 'not_found');
}

const clip = (text: string) => text.length > 300 ? `${text.slice(0, 300)}…` : text;
function stateList(value: unknown, name: string): StudentHomeworkState[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => !(STUDENT_HOMEWORK_STATES as readonly unknown[]).includes(item))) throw new BerryError(`${name}는 ${STUDENT_HOMEWORK_STATES.join('·')} 중에서 골라 주세요.`);
  return value as StudentHomeworkState[];
}
/** Students × homework, filtered exactly on the server (see studentHomework). */
async function studentHomeworkTool(args: Data, ctx: BearerContext) {
  const all = stateList(args.all, 'all'), none = stateList(args.none, 'none');
  const number = args.student_number === undefined ? null : boundedInt(args.student_number, 0, 1, 999, 'student_number');
  const classes = args.class_id === undefined ? await ownedClasses(ctx.uid) : [await ownedClass(ctx.uid, args.class_id)];
  const nowMs = Date.now(), reveal = args.reveal_names === true && ctx.scopes.includes('names');
  const result = [];
  for (const cls of classes) {
    const tasks = (await ownedAssignments(ctx.uid, cls.id)).filter(task => args.assignment_status !== 'open' || !task.dueAt || Date.parse(task.dueAt) >= nowMs);
    const students = (await roster(cls.id)).filter(student => number === null || student.number === number);
    if (!students.length) continue;
    const submissions = new Map<string, Data[]>();
    await Promise.all(tasks.map(async task => {const snap = await db().collection('submissions').where('assignmentId', '==', task.id).select('studentId', 'status', 'submittedAt', 'feedback').get(); submissions.set(task.id, snap.docs.map(doc => doc.data()));}));
    const byId = new Map(students.map(student => [student.id, student]));
    const rows = studentHomework(students, tasks.map(task => ({id: task.id, title: String(task.title ?? ''), dueAt: task.dueAt ?? null, targetStudentIds: task.targetStudentIds ?? []})), submissions, {all, none});
    result.push({class: {id: cls.id, name: cls.name}, assignmentCount: tasks.length, matched: rows.length, students: rows.slice(0, MAX_TOOL_RESULT_ITEMS).map(row => ({number: row.number, label: studentLabel(byId.get(row.studentId)!, ctx.scopes, args.reveal_names), counts: row.counts, homework: row.items.map(item => ({title: item.title, dueAt: seoulTime(item.dueAt), state: item.state, late: item.late, feedback: item.feedback === null ? null : clip(reveal ? item.feedback : maskNames(item.feedback, students)), link: `/teacher/homework?classId=${cls.id}&assignmentId=${item.assignmentId}`}))}))});
  }
  if (number !== null && !result.length) throw new BerryError(`${number}번 학생을 찾을 수 없어요.`, 404, 'not_found');
  return {filter: {all, none}, timezone: 'Asia/Seoul', classes: result, matchedTotal: result.reduce((sum, cls) => sum + cls.matched, 0), note: 'matched 학생을 빠짐없이 모두 말하세요. 거름은 서버에서 정확히 계산된 결과입니다.'};
}

/** Sensitive entries never leave the server through this path, whatever the arguments say. */
async function searchNotebook(args: Data, ctx: BearerContext) {
  const from = isoDate(args.from, 'from'), to = isoDate(args.to, 'to');
  if (to < from || Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 400 * 86_400_000) throw new BerryError('기간은 400일 이내여야 해요.');
  const limit = boundedInt(args.limit, 30, 1, 100, 'limit'), number = args.student_number === undefined ? null : boundedInt(args.student_number, 0, 1, 999, 'student_number');
  const query = typeof args.query === 'string' ? args.query.trim().slice(0, 100).toLowerCase() : '';
  const classId = args.class_id === undefined ? null : (await ownedClass(ctx.uid, args.class_id)).id;
  // Range on a single field only: no composite index is required. Sensitive rows are dropped below, never returned.
  const snap = await db().collection(`teacherNotebooks/${ctx.uid}/entries`).where('date', '>=', from).where('date', '<=', to).limit(1500).get();
  const classIds = new Set<string>();
  snap.docs.forEach(doc => (doc.data().students ?? []).forEach((ref: Data) => classIds.add(ref.classId)));
  const rosters = new Map<string, Student[]>();
  // Every owned class, so names typed into a body are masked even when the entry links no student.
  for (const cls of await ownedClasses(ctx.uid)) rosters.set(cls.id, await roster(cls.id));
  for (const id of classIds) if (!rosters.has(id)) {const cls = await db().doc(`classes/${id}`).get(); if (cls.exists && cls.data()!.ownerUid === ctx.uid) rosters.set(id, await roster(id));}
  const reveal = args.reveal_names === true && ctx.scopes.includes('names'), everyone = [...rosters.values()].flat();
  const entries = [];
  for (const doc of snap.docs.sort((a, b) => String(b.data().date).localeCompare(String(a.data().date)))) {
    const data = doc.data();
    if (data.sensitive) continue;
    const refs = (data.students ?? []) as {classId: string; studentId: string}[];
    if (classId && !refs.some(ref => ref.classId === classId)) continue;
    const people = refs.map(ref => rosters.get(ref.classId)?.find(student => student.id === ref.studentId)).filter((student): student is Student => !!student);
    if (number !== null && !people.some(student => student.number === number)) continue;
    let body = '';
    try {body = openBody(data.body, ctx.uid, doc.id) ?? '';} catch (error) {if (error instanceof NotebookError) throw new BerryError('교무수첩 보안 설정이 준비되지 않았어요.', 503, 'server_error'); throw error;}
    if (query && !body.toLowerCase().includes(query)) continue;
    const shown = reveal ? body : maskNames(body, everyone);
    entries.push({date: data.date, tags: ((data.tags ?? []) as NotebookTag[]).map(tag => NOTEBOOK_TAG_LABELS[tag] ?? tag), students: people.map(student => ({number: student.number, label: studentLabel(student, ctx.scopes, args.reveal_names)})), body: shown.length > 300 ? `${shown.slice(0, 300)}…` : shown, ...(data.pending ? {pending: true} : {})});
    if (entries.length >= limit) break;
  }
  return {from, to, entries, note: '민감 기록(상담·건강·가정)은 포함되지 않습니다.', alias: alias(7)};
}
