import {TEMPLATES, type BookFormat, type BookInput, type BookJobView, type JobStatus, type Skip, type Topic} from './types';

/** Pure rules: input, time estimate, progress. No Firebase here. */
export class BookInputError extends Error {}
const fail = (message: string): never => {throw new BookInputError(message);};
/** One school year of about 200 works a month, with room to spare. */
export const WORK_LIMIT = 2000, JOB_LIMIT = 10, ACTIVE_LIMIT = 2, ADD_LIMIT = 400, ADD_BATCH = 20, VIEW_BATCH = 60, KEEP_DAYS = 30, LETTER_LIMIT = 2000;

/** Every teacher. CLASS_BOOK_MODE=admin or off closes it again without a new build. */
export function classBookAllowed(role: string, mode = process.env.CLASS_BOOK_MODE) {
  if (role === 'student' || mode === 'off') return false;
  return mode !== 'admin' || role === 'admin' || role === 'superadmin';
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
  if (!TEMPLATES.some(t => t.id === v.template)) return fail('디자인을 골라 주세요.');
  const from = day(v.from), to = day(v.to);
  if (from > to) return fail('시작일이 종료일보다 늦어요.');
  const formats = (['print', 'ebook'] as BookFormat[]).filter(f => Array.isArray(v.formats) && v.formats.includes(f));
  if (!formats.length) return fail('인쇄용과 이북용 중 하나 이상을 골라 주세요.');
  const title = field(v.title, '책 제목', 40).replace(/\n/g, ' ');
  if (!title) return fail('책 제목을 써 주세요.');
  return {kind: v.kind, studentId, template: String(v.template), from, to, title, teacher: field(v.teacher, '선생님 이름', 30).replace(/\n/g, ' '), letter: field(v.letter, '여는 글', LETTER_LIMIT), closing: field(v.closing, '맺음말', LETTER_LIMIT), formats, skip: skipOf(v.skip), only: onlyOf(v.only)};
}

/** March to the end of February, the school year `today` (YYYY-MM-DD) belongs to. */
export function schoolYear(today: string) {
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 3 ? 1 : 0);
  return {from: `${year}-03-01`, to: new Date(Date.UTC(year + 1, 2, 0)).toISOString().slice(0, 10)};
}
const TOPIC = /^[\w-]{1,128}(~[\w-]{1,128})?$/, WORK = /^[\w-]{1,128}:[\w-]{1,128}$/;
export function skipOf(value: unknown): Skip {
  if (value === undefined || value === null) return {topics: [], works: []};
  const v = value as Record<string, unknown>, list = (x: unknown, limit: number, shape: RegExp) => Array.isArray(x) && x.length <= limit && x.every(k => typeof k === 'string' && shape.test(k)) ? [...new Set(x as string[])] : fail('고른 작품을 확인해 주세요. 화면을 새로 고친 뒤 다시 골라 주세요.');
  return {topics: list(v.topics, 600, TOPIC), works: list(v.works, 4000, WORK)};
}
export const DRAWER_LIMIT = 4000;
/** Work keys from a request, each once. */
export const workKeys = (value: unknown): string[] => Array.isArray(value) && value.length <= DRAWER_LIMIT && value.every(k => typeof k === 'string' && WORK.test(k)) ? [...new Set(value as string[])] : fail('고른 작품을 확인해 주세요. 화면을 새로 고친 뒤 다시 골라 주세요.');
const onlyOf = (value: unknown) => value === undefined || value === null ? null : workKeys(value);
export type Drawer = {works: string[]; out: string[]};
/** Puts works in and takes works out. What a teacher took out is remembered, so nothing automatic ever puts it back. */
export function changeDrawer(old: Drawer, put: string[], take: string[]): Drawer {
  const gone = new Set(take), added = new Set(put.filter(k => !gone.has(k)));
  const works = [...old.works.filter(k => !gone.has(k)), ...[...added].filter(k => !old.works.includes(k))];
  if (works.length > DRAWER_LIMIT) fail(`문집 서랍에는 ${DRAWER_LIMIT.toLocaleString('ko')}점까지 담을 수 있어요.`);
  return {works, out: [...new Set([...old.out.filter(k => !added.has(k)), ...gone])].slice(-DRAWER_LIMIT)};
}
/** A topic with nothing left in is kept by its own name, so work handed in later stays out as well. */
export function toSkip(topics: Topic[], off: Set<string>): Skip {
  const skip: Skip = {topics: [], works: []};
  for (const t of topics) {
    const out = t.works.filter(w => off.has(w.key));
    if (out.length === t.works.length) skip.topics.push(t.key); else skip.works.push(...out.map(w => w.key));
  }
  return skip;
}
export function offWorks(topics: Topic[], skip: Skip): Set<string> {
  const whole = new Set(skip.topics), single = new Set(skip.works);
  return new Set(topics.flatMap(t => t.works.filter(w => whole.has(t.key) || single.has(w.key)).map(w => w.key)));
}
export type Shape = 'all' | 'photo' | 'video' | 'text' | 'other';
export type Seen = {topic: Topic; works: Topic['works']};
/** What the list shows. Every box and button acts on these works and on nothing else. */
export function searchTopics(topics: Topic[], find: {from: string; to: string; studentId: string; shape: Shape; made: 'all' | Topic['made']; text: string}): Seen[] {
  // The same reading as the ontology's finder (work-map/find.ts): no spaces, case or '#', and "1월" is not in "11월".
  const fold = (s: string) => s.normalize('NFC').replace(/[\s#]+/g, '').toLowerCase(), words = find.text.split(/\s+/).map(fold).filter(Boolean);
  const says = words.map(w => /^\d/.test(w) ? (t: string) => {for (let at = t.indexOf(w); at >= 0; at = t.indexOf(w, at + 1)) if (!/\d/.test(t[at - 1] ?? '')) return true; return false;} : (t: string) => t.includes(w));
  const has = (...parts: string[]) => {if (!words.length) return true; const all = parts.map(fold); return says.every(say => all.some(say));};
  return topics.filter(t => find.made === 'all' || t.made === find.made).map(topic => {
    const tags = topic.tags ?? [], named = has(topic.title, topic.room, ...tags);
    return {topic, works: topic.works.filter(w => w.date >= find.from && w.date <= find.to && (!find.studentId || w.studentId === find.studentId)
      && (find.shape === 'all' || (find.shape === 'video' ? w.video : find.shape === 'text' ? w.text : find.shape === 'other' ? w.sound : !w.video)) && (named || has(topic.title, topic.room, w.title, w.who, ...tags)))};
  }).filter(s => s.works.length);
}
/** 하늘_바다.jpg → 하늘. Only when exactly one child of the class is named in the file name; the longest name wins over one inside it. */
export function childInFileName(name: string, students: {id: string; name: string}[]): string {
  const text = name.normalize('NFC').replace(/\.[^.]+$/, ''), found = students.filter(s => s.name.length > 1 && text.includes(s.name.normalize('NFC')));
  const best = found.filter(s => !found.some(o => o !== s && o.name.length > s.name.length && o.name.includes(s.name)));
  return best.length === 1 ? best[0].id : '';
}
export const periodLabel = (from: string, to: string) => `${from.slice(0, 4)}. ${Number(from.slice(5, 7))}. ~ ${to.slice(0, 4)}. ${Number(to.slice(5, 7))}.`;

/** Seconds to expect: start-up, each picture, each page per format. The server took 244s for 1,600 works on 430 pages and 36s for 64 on 38 (2026-12-22); this promises about half as much again. */
export const estimateSeconds = (works: number, pages: number, formats: number) => Math.round(40 + works * .12 + pages * formats * .2);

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
