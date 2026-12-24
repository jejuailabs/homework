/**
 * 교실 하루: one class's one day on a single sheet. Pure rules shared by the screen and the server; no Node built-ins.
 * Attendance, checks and the memo are this sheet's own record. Lessons, homework and notices are read from where they live.
 */
export class DayError extends Error {constructor(message: string, public status = 400, public code = 'INVALID_REQUEST', public current?: string) {super(message);}}

/** The order one tap moves through. 출석 is the default and is never stored. */
export const ATTENDANCE = ['present', 'absent', 'late', 'early', 'out'] as const;
export type Attendance = typeof ATTENDANCE[number];
export const ATTENDANCE_LABELS: Record<Attendance, string> = {present: '출석', absent: '결석', late: '지각', early: '조퇴', out: '결과'};
export const REASONS = ['sick', 'excused', 'unexcused', 'etc'] as const;
export type Reason = typeof REASONS[number];
export const REASON_LABELS: Record<Reason, string> = {sick: '질병', excused: '인정', unexcused: '미인정', etc: '기타'};
export type Mark = {status: Exclude<Attendance, 'present'>; reason?: Reason; note?: string};
export type DayRecord = {attendance: Record<string, Mark>; checks: Record<string, string[]>; memo: string};
/** A removed column is only hidden, so the days it was used on keep their marks. */
export type CheckColumn = {id: string; name: string; hidden?: true};
export type DayPatch = {attendance?: Record<string, Mark | null>; checks?: {column: string; studentId: string; on: boolean}[]; memo?: {text: string; before: string}};

export type DayStudent = {id: string; number: number; name: string};
export type HomeworkState = 'none' | 'submitted' | 'done' | 'revision';
export type DayHomework = {id: string; title: string; dueToday: boolean; states: Record<string, HomeworkState>};
export type DayNotice = {id: string; items: {kind: string; text: string}[]; files: number; published: boolean; read: number; total: number};

export const MAX_COLUMNS = 8, MAX_ALL_COLUMNS = 60, MAX_COLUMN_NAME = 12, MAX_MARK_NOTE = 40, MAX_MEMO = 3000, MAX_HOMEWORK = 5;
const ID = /^[A-Za-z0-9_-]{1,200}$/;
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const line = (value: unknown, max: number, label: string) => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (text.length > max) throw new DayError(`${label}은(는) ${max}자까지 쓸 수 있어요.`);
  return text;
};
const checkId = (value: unknown, label: string) => {if (typeof value !== 'string' || !ID.test(value)) throw new DayError(`${label}을(를) 확인해 주세요.`); return value;};
export const nextAttendance = (status: Attendance): Attendance => ATTENDANCE[(ATTENDANCE.indexOf(status) + 1) % ATTENDANCE.length];

function markInput(value: unknown): Mark | null {
  if (value === null) return null;
  const raw = object(value);
  if (raw.status === 'present') return null;
  if (!ATTENDANCE.includes(raw.status as Attendance)) throw new DayError('출결을 확인해 주세요.');
  if (raw.reason !== undefined && raw.reason !== null && !REASONS.includes(raw.reason as Reason)) throw new DayError('사유를 확인해 주세요.');
  const note = line(raw.note, MAX_MARK_NOTE, '출결 메모');
  return {status: raw.status as Mark['status'], ...(raw.reason ? {reason: raw.reason as Reason} : {}), ...(note ? {note} : {})};
}
const memoText = (value: unknown) => {
  if (typeof value !== 'string') throw new DayError('메모를 확인해 주세요.');
  if (value.length > MAX_MEMO) throw new DayError(`메모는 ${MAX_MEMO}자까지 쓸 수 있어요.`);
  return value.replace(/\r\n/g, '\n').trimEnd();
};
/** Students and columns must belong to this class: ids from the browser are never trusted. */
export function dayPatchInput(value: unknown, studentIds: ReadonlySet<string>, columnIds: ReadonlySet<string>): DayPatch {
  const raw = object(value), patch: DayPatch = {};
  const student = (id: unknown) => {if (!studentIds.has(checkId(id, '학생'))) throw new DayError('명단에 없는 학생이 있어요. 화면을 새로고침해 주세요.', 409, 'ROSTER_CHANGED'); return id as string;};
  if (raw.attendance !== undefined) patch.attendance = Object.fromEntries(Object.entries(object(raw.attendance)).map(([id, mark]) => [student(id), markInput(mark)]));
  if (raw.checks !== undefined) {
    if (!Array.isArray(raw.checks) || raw.checks.length > 2000) throw new DayError('확인 칸을 다시 눌러 주세요.');
    patch.checks = raw.checks.map(item => {
      const row = object(item);
      if (!columnIds.has(checkId(row.column, '확인 칸'))) throw new DayError('없어진 확인 칸이에요. 화면을 새로고침해 주세요.', 409, 'COLUMN_CHANGED');
      return {column: row.column as string, studentId: student(row.studentId), on: row.on === true};
    });
  }
  if (raw.memo !== undefined) {const memo = object(raw.memo); patch.memo = {text: memoText(memo.text), before: memoText(memo.before)};}
  if (!patch.attendance && !patch.checks && !patch.memo) throw new DayError('바꿀 내용이 없어요.');
  return patch;
}
export const emptyDay = (): DayRecord => ({attendance: {}, checks: {}, memo: ''});
/** Only what the patch names moves, so a sheet left open elsewhere cannot undo newer marks. */
export function applyPatch(record: DayRecord, patch: DayPatch): DayRecord {
  const attendance = {...record.attendance}, checks = new Map(Object.entries(record.checks).map(([id, list]) => [id, new Set(list)]));
  for (const [id, mark] of Object.entries(patch.attendance ?? {})) if (mark) attendance[id] = mark; else delete attendance[id];
  for (const {column, studentId, on} of patch.checks ?? []) {
    const set = checks.get(column) ?? new Set<string>();
    if (on) set.add(studentId); else set.delete(studentId);
    checks.set(column, set);
  }
  // Text has no smaller parts to merge: if it changed elsewhere, the teacher chooses.
  if (patch.memo && record.memo !== patch.memo.before && record.memo !== patch.memo.text) throw new DayError('다른 화면에서 메모가 바뀌었어요.', 409, 'TEXT_CHANGED', record.memo);
  return {attendance, checks: Object.fromEntries([...checks].filter(([, set]) => set.size).map(([id, set]) => [id, [...set]])), memo: patch.memo ? patch.memo.text : record.memo};
}
export const isEmptyDay = (record: DayRecord) => !record.memo && !Object.keys(record.attendance).length && !Object.keys(record.checks).length;

export function columnsOf(value: unknown): CheckColumn[] {
  return Array.isArray(value) ? value.flatMap(item => {const {id, name, hidden} = object(item); return typeof id === 'string' && typeof name === 'string' ? [{id, name, ...(hidden ? {hidden: true as const} : {})}] : [];}) : [];
}
/** add {name} / rename {id, name} / hide {id}. Adding a name that was hidden brings that column, and its past marks, back. */
export function changeColumns(columns: CheckColumn[], value: unknown, newId: () => string): CheckColumn[] {
  const raw = object(value), shown = columns.filter(column => !column.hidden);
  const named = () => {const name = line(raw.name, MAX_COLUMN_NAME, '칸 이름'); if (!name) throw new DayError('칸 이름을 적어 주세요.'); if (shown.some(column => column.name === name && column.id !== raw.id)) throw new DayError('같은 이름의 칸이 있어요.'); return name;};
  if (raw.action === 'add') {
    const name = named(), old = columns.find(column => column.hidden && column.name === name);
    if (shown.length >= MAX_COLUMNS) throw new DayError(`확인 칸은 ${MAX_COLUMNS}개까지 둘 수 있어요.`);
    if (old) return [...columns.filter(column => column !== old), {id: old.id, name}];
    if (columns.length >= MAX_ALL_COLUMNS) throw new DayError('그동안 만든 칸이 너무 많아요. 예전 이름을 다시 써 주세요.');
    return [...columns, {id: newId(), name}];
  }
  const target = shown.find(column => column.id === raw.id);
  if (!target) throw new DayError('칸을 찾을 수 없어요.', 404, 'NOT_FOUND');
  if (raw.action === 'rename') {const name = named(); return columns.map(column => column === target ? {...column, name} : column);}
  if (raw.action === 'hide') return columns.map(column => column === target ? {...column, hidden: true as const} : column);
  throw new DayError('요청을 확인해 주세요.');
}
/** The columns in use now, and hidden ones that still hold marks on this day. */
export const columnsFor = (columns: CheckColumn[], record: DayRecord) => columns.filter(column => !column.hidden || record.checks[column.id]?.length);

type Task = {id: string; title: string; createdDay: string; dueDay: string | null; hidden: boolean; targets: string[] | null};
/** Homework to look at on a day: due that day, or handed out that day with no due date. */
export function homeworkFor(tasks: Task[], date: string) {
  return tasks.filter(task => !task.hidden && (task.dueDay ? task.dueDay === date : task.createdDay === date))
    .sort((a, b) => Number(!!b.dueDay) - Number(!!a.dueDay) || a.createdDay.localeCompare(b.createdDay) || a.title.localeCompare(b.title, 'ko'));
}
export const homeworkState = (status: unknown): HomeworkState => status === 'submitted' || status === 'done' || status === 'revision' ? status : 'none';
export const HOMEWORK_LABELS: Record<HomeworkState, string> = {none: '안 냄', submitted: '냄', done: '확인함', revision: '다시'};

export function attendanceCounts(record: DayRecord, students: readonly DayStudent[]): Record<Attendance, number> {
  const counts: Record<Attendance, number> = {present: 0, absent: 0, late: 0, early: 0, out: 0};
  for (const student of students) counts[record.attendance[student.id]?.status ?? 'present']++;
  return counts;
}
/** Rows for the teacher's own CSV: one per student with anything marked, one per memo. Reasons and notes only with `detail`. */
export function exportRows(days: {date: string; className: string; record: DayRecord; columns: CheckColumn[]; students: ReadonlyMap<string, DayStudent>}[], detail: boolean): string[][] {
  const rows = [['날짜', '학급', '번호', '이름', '출결', '사유', '출결 메모', '확인한 것', '업무 메모']];
  for (const {date, className, record, columns, students} of days) {
    const marked = new Set([...Object.keys(record.attendance), ...Object.values(record.checks).flat()]);
    const people = [...marked].map(id => students.get(id) ?? {id, number: 0, name: '(명단에 없음)'}).sort((a, b) => a.number - b.number || a.name.localeCompare(b.name, 'ko'));
    for (const {id, number, name} of people) {
      const mark = record.attendance[id];
      rows.push([date, className, number ? String(number) : '', name, ATTENDANCE_LABELS[mark?.status ?? 'present'], detail && mark?.reason ? REASON_LABELS[mark.reason] : '', detail ? mark?.note ?? '' : '', columns.filter(column => record.checks[column.id]?.includes(id)).map(column => column.name).join(', '), '']);
    }
    if (record.memo && detail) rows.push([date, className, '', '', '', '', '', '', record.memo]);
  }
  return rows;
}
export const markText = (mark: Mark | undefined, detail = true) => !mark ? ATTENDANCE_LABELS.present : `${ATTENDANCE_LABELS[mark.status]}${detail && mark.reason ? `(${REASON_LABELS[mark.reason]})` : ''}${detail && mark.note ? ` ${mark.note}` : ''}`;
