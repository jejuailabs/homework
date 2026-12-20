/**
 * 알림장의 순수 규칙. 서버, 화면, 베리 도구, 단위 시험이 같이 쓴다(브라우저에서도 안전: 서버 코드 없음).
 * 알림장 하나 = 학급 하나 × 날짜 하나 × 번호 항목들. 정한 시각(publishAt)이 지나면 학생과 학부모 링크에 보인다.
 */
export class NoticeError extends Error {constructor(message: string) {super(message);}}
export const NOTICE_KINDS = ['note', 'supply', 'homework'] as const;
export type NoticeKind = typeof NOTICE_KINDS[number];
export const KIND_LABELS: Record<NoticeKind, string> = {note: '알림', supply: '준비물', homework: '숙제'};
export type NoticeItem = {kind: NoticeKind; text: string; assignmentId?: string};
export type NoticeFile = {id: string; name: string; kind: string; size: number};
export type NoticeDoc = {
  ownerUid: string; classId: string; feed: string; date: string; items: NoticeItem[]; files: NoticeFile[];
  /** null = 반 전체. 일부 학생에게 보낸 알림장은 학부모 링크에 나가지 않는다. */
  targetStudentIds: string[] | null;
  publishAt: string; createdAt: string; updatedAt: string; editedAt: string | null;
  /** 고친 뒤 "다시 확인받기"를 고르면 이 시각 이전의 확인은 세지 않는다. */
  recheckFrom: string | null; deletedAt: string | null; version: number;
};

export const MAX_ITEMS = 20, MAX_ITEM_TEXT = 300, MAX_FILES = 5, MAX_SCHEDULE_DAYS = 60, MAX_RANGE_DAYS = 62;
export const STUDENT_DAYS = 30, FAMILY_DAYS = 14;
const DAY = 86_400_000, KST = 9 * 3_600_000, DATE = /^\d{4}-\d{2}-\d{2}$/, ID = /^[A-Za-z0-9_-]{1,200}$/;

// ---- 날짜 (서울 기준) ----
export const seoulDay = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export function dayInput(value: unknown, label = '날짜') {
  if (typeof value !== 'string' || !DATE.test(value)) throw new NoticeError(`${label}를 확인해 주세요.`);
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) throw new NoticeError(`${label}를 확인해 주세요.`);
  return value;
}
/** 다음 수업일(토·일은 건너뛴다). 휴업일은 일정에 있을 때 함께 보여 줄 뿐 여기서는 모른다. */
export function nextSchoolDay(date: string) {
  let next = addDays(date, 1);
  while ([0, 6].includes(new Date(`${next}T00:00:00Z`).getUTCDay())) next = addDays(next, 1);
  return next;
}
export const dayLabel = (date: string) => {const day = new Date(`${date}T00:00:00Z`); return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일 ${'일월화수목금토'[day.getUTCDay()]}요일`;};
export function timeLabel(iso: string) {
  const at = new Date(Date.parse(iso) + KST), hour = at.getUTCHours(), minute = at.getUTCMinutes();
  return `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일 ${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ''}`;
}
/** 학급과 날짜를 한 칸에 묶은 검색용 값: 한 칸 범위 검색이라 따로 색인을 만들 필요가 없다. */
export const feedKey = (classId: string, date: string) => `${classId}|${date}`;

// ---- 입력 검사 ----
const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/ {2,}/g, ' ').trim();
export function itemsInput(value: unknown): NoticeItem[] {
  if (!Array.isArray(value)) throw new NoticeError('알림장 내용을 적어 주세요.');
  const items = value.slice(0, MAX_ITEMS + 1).flatMap(raw => {
    const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    if (typeof row.text !== 'string') throw new NoticeError('알림장 내용을 확인해 주세요.');
    const text = clean(row.text);
    if (!text) return [];
    if (text.length > MAX_ITEM_TEXT) throw new NoticeError(`한 항목은 ${MAX_ITEM_TEXT}자까지 쓸 수 있어요.`);
    const kind = NOTICE_KINDS.includes(row.kind as NoticeKind) ? row.kind as NoticeKind : 'note';
    const linked = kind === 'homework' && typeof row.assignmentId === 'string' && ID.test(row.assignmentId) ? {assignmentId: row.assignmentId} : {};
    return [{kind, text, ...linked}];
  });
  if (!items.length) throw new NoticeError('알림장 내용을 한 줄 이상 적어 주세요.');
  if (value.length > MAX_ITEMS) throw new NoticeError(`항목은 ${MAX_ITEMS}개까지 쓸 수 있어요.`);
  return items;
}
export function idsInput(value: unknown, label: string, max: number): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max || value.some(item => typeof item !== 'string' || !ID.test(item))) throw new NoticeError(`${label} 확인해 주세요.`);
  return [...new Set(value as string[])];
}
/** 비우면 지금. 지난 시각은 지금으로 본다(화면을 열어 둔 사이 시각이 지난 경우). */
export function publishInput(value: unknown, now = Date.now()) {
  if (value === undefined || value === null || value === '' || value === 'now') return new Date(now).toISOString();
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) throw new NoticeError('예약 시각을 확인해 주세요.');
  if (ms > now + MAX_SCHEDULE_DAYS * DAY) throw new NoticeError(`예약은 ${MAX_SCHEDULE_DAYS}일 안으로 정해 주세요.`);
  return new Date(Math.max(ms, now)).toISOString();
}
export function rangeInput(from: unknown, to: unknown, now = Date.now()) {
  const end = to ? dayInput(to) : addDays(seoulDay(now), 7), start = from ? dayInput(from) : addDays(end, -21);
  if (start > end) throw new NoticeError('시작일이 끝나는 날보다 늦어요.');
  if (addDays(start, MAX_RANGE_DAYS) < end) throw new NoticeError(`한 번에 ${MAX_RANGE_DAYS}일까지 볼 수 있어요.`);
  return {from: start, to: end};
}

// ---- 누가 볼 수 있나 ----
type Visible = Pick<NoticeDoc, 'publishAt' | 'targetStudentIds' | 'deletedAt'>;
export const isPublished = (notice: Pick<NoticeDoc, 'publishAt' | 'deletedAt'>, now = Date.now()) => !notice.deletedAt && Date.parse(notice.publishAt) <= now;
export const studentSees = (notice: Visible, studentId: string, now = Date.now()) => isPublished(notice, now) && (!notice.targetStudentIds || notice.targetStudentIds.includes(studentId));
/** 학부모 링크는 반 전체 알림장만 보여 준다. 한 학생에게 보낸 내용은 절대 나가지 않는다. */
export const familySees = (notice: Visible, now = Date.now()) => isPublished(notice, now) && notice.targetStudentIds === null;
export const confirmed = (readAt: string | undefined | null, notice: Pick<NoticeDoc, 'recheckFrom'>) => !!readAt && (!notice.recheckFrom || readAt >= notice.recheckFrom);
/** 새 날짜가 먼저, 같은 날은 늦게 쓴 것이 먼저. */
export const sortNotices = <T extends {date: string; createdAt: string}>(rows: T[]) => [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

export type Pupil = {id: string; number: number; name: string};
/** 받은 학생과 아직 확인하지 않은 학생. 지금 명단에 있는 학생만 센다. */
export function readState(notice: Pick<NoticeDoc, 'targetStudentIds' | 'recheckFrom'>, students: Pupil[], reads: Map<string, string>) {
  const targets = students.filter(student => !notice.targetStudentIds || notice.targetStudentIds.includes(student.id));
  const unread = targets.filter(student => !confirmed(reads.get(student.id), notice));
  return {total: targets.length, read: targets.length - unread.length, unread: unread.map(student => student.id)};
}

/** 내용·대상·날짜가 실제로 바뀌었는지. 이미 나간 알림장이 바뀌면 "수정됨"이 붙는다. */
export function contentChanged(before: Pick<NoticeDoc, 'items' | 'files' | 'date' | 'targetStudentIds'>, after: Pick<NoticeDoc, 'items' | 'files' | 'date' | 'targetStudentIds'>) {
  const key = (row: typeof before) => JSON.stringify([row.date, row.items.map(item => [item.kind, item.text]), row.files.map(file => file.id), row.targetStudentIds ? [...row.targetStudentIds].sort() : null]);
  return key(before) !== key(after);
}

// ---- 자동 채우기 ----
export type SourceTask = {id: string; title: string; createdAt: string; dueAt: string | null; visibility?: string; targetStudentIds?: string[]};
export type Suggestion = {key: string; group: 'homework' | 'due' | 'timetable' | 'event'; item: NoticeItem; part: boolean};
/** 그날 낸 숙제, 그리고 그날이나 다음 수업일에 마감되는 숙제. 일부 학생 숙제는 표시만 해 두고 선생님이 고른다. */
export function homeworkSuggestions(tasks: SourceTask[], date: string, studentCount: number): Suggestion[] {
  const until = nextSchoolDay(date);
  return tasks.filter(task => task.visibility !== 'hidden' && task.title).flatMap(task => {
    const made = seoulDay(Date.parse(task.createdAt)), due = task.dueAt ? seoulDay(Date.parse(task.dueAt)) : null;
    const group = made === date ? 'homework' as const : due && due >= date && due <= until && made < date ? 'due' as const : null;
    if (!group) return [];
    const title = clean(task.title).slice(0, MAX_ITEM_TEXT - 60), when = due ? ` (${dayLabel(due)}까지)` : '';
    return [{key: `${group}:${task.id}`, group, item: {kind: 'homework' as const, text: `${title}${when}`, assignmentId: task.id}, part: !!task.targetStudentIds && task.targetStudentIds.length < studentCount, createdAt: task.createdAt}];
  }).sort((a, b) => a.group.localeCompare(b.group) * -1 || a.createdAt.localeCompare(b.createdAt)).map(({createdAt: _at, ...row}) => row);
}
export function timetableSuggestion(slots: {day: number; period: number; subject: string}[], date: string): Suggestion[] {
  const next = nextSchoolDay(date), day = new Date(`${next}T00:00:00Z`).getUTCDay();
  const line = slots.filter(slot => slot.day === day && slot.subject).sort((a, b) => a.period - b.period).map(slot => `${slot.period} ${slot.subject}`).join(', ');
  return line ? [{key: `timetable:${next}`, group: 'timetable', item: {kind: 'note', text: clean(`${dayLabel(next)} 시간표: ${line}`).slice(0, MAX_ITEM_TEXT)}, part: false}] : [];
}
/** 학교 일정만 쓴다. 회의·개인 일정은 알림장에 나가면 안 되므로 후보에도 넣지 않는다. */
export function eventSuggestions(events: {id: string; title: string; kind: string}[], date: string): Suggestion[] {
  const next = nextSchoolDay(date);
  return events.filter(event => event.kind === 'school' && event.title).slice(0, 5).map(event => ({key: `event:${event.id}`, group: 'event' as const, item: {kind: 'note' as const, text: clean(`${dayLabel(next)} ${event.title}`).slice(0, MAX_ITEM_TEXT)}, part: false}));
}

// ---- 공개 범위 (featureAccess/classNotice) ----
export type NoticeAccess = {mode: 'admins' | 'allowlist' | 'all' | 'off'; teacherUids: string[]};
/** 문서가 없으면 관리자만. 모르는 값도 관리자만으로 본다. */
export function noticeAccess(value: unknown): NoticeAccess {
  const data = (value ?? {}) as Partial<NoticeAccess>;
  const mode = data.mode === 'all' || data.mode === 'allowlist' || data.mode === 'off' ? data.mode : 'admins';
  return {mode, teacherUids: Array.isArray(data.teacherUids) ? data.teacherUids.filter((uid): uid is string => typeof uid === 'string' && ID.test(uid)).slice(0, 500) : []};
}
export function noticeAllowed(config: NoticeAccess, uid: string, role: string, killSwitch?: string) {
  if (killSwitch === 'true' || role === 'student' || config.mode === 'off') return false;
  if (role === 'admin' || role === 'superadmin') return true;
  return config.mode === 'all' || config.mode === 'allowlist' && config.teacherUids.includes(uid);
}

// ---- 학부모 링크 ----
export const SHARE_DEFAULT_DAYS = 90, SHARE_MAX_DAYS = 200;
export const isShareToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export function shareDays(value: unknown) {
  if (value === undefined || value === null) return SHARE_DEFAULT_DAYS;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > SHARE_MAX_DAYS) throw new NoticeError(`기간은 1~${SHARE_MAX_DAYS}일로 정해 주세요.`);
  return value;
}
export function shareActive(share: {expiresAt?: unknown; revokedAt?: unknown} | undefined, now = Date.now()) {
  if (!share || share.revokedAt) return false;
  const end = typeof share.expiresAt === 'string' ? Date.parse(share.expiresAt) : NaN;
  return Number.isFinite(end) && end > now;
}

// ---- 문자·복사 ----
const line = (item: NoticeItem, index: number) => `${index + 1}. ${item.kind === 'note' ? '' : `[${KIND_LABELS[item.kind]}] `}${item.text}`;
export const noticeText = (date: string, items: NoticeItem[]) => [`${dayLabel(date)} 알림장`, ...items.map(line)].join('\n');
/** 휴대폰 문자 앱에 채울 글. 내용은 링크에서 보므로 문자는 짧게 둔다. */
export const smsText = (className: string, url: string, date?: string) => `[${className} 알림장]${date ? ` ${dayLabel(date)}` : ''}\n${url}`;
/** 아이폰은 `&`, 안드로이드는 `?`로 본문을 받는다. 받는 사람은 비워 두고 선생님이 직접 고른다. */
export const smsHref = (body: string, ios: boolean) => `sms:${ios ? '&' : '?'}body=${encodeURIComponent(body)}`;
