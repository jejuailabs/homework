import {TEMPLATES, type BookFormat, type BookInput, type BookJobView, type JobStatus} from './types';

/** Pure rules: input, time estimate, progress. No Firebase here. */
export class BookInputError extends Error {}
const fail = (message: string): never => {throw new BookInputError(message);};
/** One school year of about 200 works a month, with room to spare. */
export const WORK_LIMIT = 2000, JOB_LIMIT = 10, ACTIVE_LIMIT = 2, KEEP_DAYS = 30, LETTER_LIMIT = 2000;

/** off / admin (default while this is being tried) / all. */
export function classBookAllowed(role: string, mode = process.env.CLASS_BOOK_MODE) {
  if (role === 'student' || mode === 'off') return false;
  return mode === 'all' || role === 'admin' || role === 'superadmin';
}

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
function field(value: unknown, label: string, limit: number) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > limit) return fail(`${label}은(는) ${limit}자 이내로 써 주세요.`);
  return value.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
}
function day(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) return fail('기간을 확인해 주세요.');
  return value;
}
export function bookInput(value: unknown): BookInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('문집 설정을 확인해 주세요.');
  const v = value as Record<string, unknown>;
  if (v.kind !== 'class' && v.kind !== 'student') return fail('반 문집인지 아이 작품집인지 골라 주세요.');
  const studentId = v.kind === 'student' ? typeof v.studentId === 'string' && /^[\w-]{1,128}$/.test(v.studentId) ? v.studentId : fail('아이를 골라 주세요.') : '';
  if (!TEMPLATES.some(t => t.id === v.template && t.ready)) return fail('디자인을 골라 주세요.');
  const from = day(v.from), to = day(v.to);
  if (from > to) return fail('시작일이 종료일보다 늦어요.');
  const formats = (['print', 'ebook'] as BookFormat[]).filter(f => Array.isArray(v.formats) && v.formats.includes(f));
  if (!formats.length) return fail('인쇄용과 이북용 중 하나 이상을 골라 주세요.');
  const title = field(v.title, '책 제목', 40).replace(/\n/g, ' ');
  if (!title) return fail('책 제목을 써 주세요.');
  return {kind: v.kind, studentId, template: String(v.template), from, to, title, teacher: field(v.teacher, '선생님 이름', 30).replace(/\n/g, ' '), letter: field(v.letter, '여는 글', LETTER_LIMIT), closing: field(v.closing, '맺음말', LETTER_LIMIT), formats};
}

/** March to the end of February, the school year `today` (YYYY-MM-DD) belongs to. */
export function schoolYear(today: string) {
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 3 ? 1 : 0);
  return {from: `${year}-03-01`, to: new Date(Date.UTC(year + 1, 2, 0)).toISOString().slice(0, 10)};
}
export const periodLabel = (from: string, to: string) => `${from.slice(0, 4)}. ${Number(from.slice(5, 7))}. ~ ${to.slice(0, 4)}. ${Number(to.slice(5, 7))}.`;

/** Seconds to expect: start-up, each picture read and shrunk, each page printed per format. Doubled from the figures measured on a desktop PC, because the server is slower. */
export function estimateSeconds(works: number, pages: number, formats: number) {
  return Math.round(40 + works * SECONDS.work * 2 + pages * formats * SECONDS.page * 2);
}
export const SECONDS = {work: .15, page: .25};

export type StoredJob = {
  ownerUid: string; classId: string; title: string; kind: 'class' | 'student'; studentId: string; studentName: string; status: JobStatus; version: number; requestHash: string;
  works: number; pages: number; parts: number; partsDone: number; estimate: number; createdAt: string; updatedAt: string; startedAt: string; finishedAt: string; expiresAt: string;
  leaseUntil: number; lease: string; files: BookJobView['files']; spine: number; error: string; broken: {id: string; title: string}[]; dispatchError: boolean; stage?: string; links?: unknown[]; attempts: number;
};
const MESSAGES: Record<string, string> = {
  BOOK_PICTURE: '읽을 수 없는 작품 사진이 있어요. 그 작품을 빼고 다시 만들 수 있어요.',
  BOOK_PICTURE_DOWNLOAD: '작품 사진을 불러오지 못했어요. 다시 만들기를 눌러 주세요.',
};
/** What the teacher sees. A job whose server run died without a word can be started again. */
export function jobView(id: string, j: StoredJob, now = Date.now()): BookJobView {
  const idle = now - Date.parse(j.updatedAt), stalled = j.status === 'queued' && (j.dispatchError || idle > 40 * 60_000) || j.status === 'working' && j.leaseUntil < now && idle > 20 * 60_000;
  const share = j.parts ? j.partsDone / j.parts : 0;
  return {
    id, title: j.title, kind: j.kind, studentName: j.studentName, status: j.status, createdAt: j.createdAt, startedAt: j.startedAt, finishedAt: j.finishedAt, expiresAt: j.expiresAt,
    works: j.works, pages: j.pages, estimate: j.estimate, percent: j.status === 'ready' ? 100 : Math.round(share * 92), joining: j.status === 'working' && !!j.parts && j.partsDone === j.parts,
    files: j.files, spine: j.spine, broken: (j.broken || []).map(b => b.title).slice(0, 30),
    message: j.status === 'failed' ? MESSAGES[j.error] ?? '문집을 끝까지 만들지 못했어요. 다시 만들기를 눌러 주세요.' : stalled ? '제작이 멈춘 것 같아요. 다시 만들기를 눌러 주세요.' : '',
    retryable: j.status === 'failed' || stalled,
  };
}
/** Seconds left, from the real pace once there is one, otherwise from the first estimate. */
export function secondsLeft(job: Pick<BookJobView, 'status' | 'startedAt' | 'percent' | 'estimate'>, now: number) {
  if (job.status === 'ready' || job.status === 'failed') return 0;
  if (!job.startedAt) return job.estimate;
  const spent = Math.max(0, (now - Date.parse(job.startedAt)) / 1000);
  const left = job.percent >= 10 ? spent / job.percent * (100 - job.percent) : job.estimate - spent;
  return Math.max(15, Math.round(left));
}
export function durationLabel(seconds: number) {
  if (seconds < 60) return '1분 안';
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? `약 ${minutes}분` : `약 ${Math.floor(minutes / 60)}시간 ${minutes % 60 ? `${minutes % 60}분` : ''}`.trim();
}
export const fileName = (title: string, name: string, kind: string) => [title, name, {print: '인쇄용_내지', cover: '인쇄용_표지', ebook: '이북'}[kind]].filter(Boolean).join('_').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').slice(0, 90) + '.pdf';
