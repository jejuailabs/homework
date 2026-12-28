/**
 * Hanging the photos a teacher gave Berry in an exhibition room. Pure rules (no server imports), shared by the server,
 * the panel's confirm card and the tests. The teacher answers one question (which room); titles, pupils and dates are
 * filled in here and only corrected by hand.
 */
import {matchArtworkStudent} from '../../lib/artwork-student-matching';
import {validArtworkDate} from '../../lib/exhibition-metadata';

/** One batch is one class; the room itself holds 300 works and shows 30 in one space. */
export const HANG_MAX = 30, ROOM_MAX = 300, ONE_SPACE = 30;
/** Photos hung per request and side by side. Each request stays short, so progress shows and a closed window loses nothing. */
export const HANG_STEP = 6, HANG_AT_ONCE = 3, HANG_TRIES = 3;
/** Photos whose written names are read in one request. */
export const NAMES_STEP = 10;
export const TITLE_MAX = 120, ARTIST_MAX = 50;

export class HangError extends Error {}
export type HangStudent = {id: string; name: string; number: number};
export type HangRoom = {id: string} | {classId: string; title: string; theme?: string};
export type HangItem = {attachmentId: string; title: string; artistName: string; studentId: string; artworkDate: string; replace: boolean};
/** `conflict`: the pupil already has a work of their own here. `hung`: this very photo is already on the wall. */
export type HangPlanItem = HangItem & {name: string; hung: boolean};
export type HangPlan = {room: {id: string | null; title: string; className: string; classId: string; works: number; hidden: boolean}; students: (HangStudent & {hasWork: boolean})[]; items: HangPlanItem[]; today: string; ai: boolean};
export type HangFailure = {attachmentId: string; reason: string};
export type HangState = {key: string; room: {id: string; title: string; className: string}; total: number; done: number; left: number; failed: (HangFailure & {title: string; artistName: string})[]; blocked: string | null};
export type HangJob = {room: {id: string; title: string; className: string; classId: string}; items: HangItem[]; done: string[]; failed: HangFailure[]; tries: Record<string, number>; blocked: string | null; createdAt: string; updatedAt: string};

const KEY = /^[A-Za-z0-9_-]{12,60}$/, ID = /^[A-Za-z0-9_-]{1,200}$/;
export const hangKey = (value: unknown) => {if (typeof value !== 'string' || !KEY.test(value)) throw new HangError('요청을 확인해 주세요.'); return value;};
const line = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Names a camera, a phone or a messenger gives by itself: they say nothing about the work. */
const CAMERA = /^(img|image|images|photo|pic|picture|dsc|dscn|dscf|pxl|mvimg|screenshot|scan|scanned|kakaotalk|kakao|snapseed|resized|edited|copy|사진|이미지|스크린샷|복사본|캡처|스캔)?[\s_\-.()\d]*$/i;
const isCameraName = (text: string) => CAMERA.test(text) || /^((img|dsc|dscn|dscf|pxl|screenshot)[\s_-]?\d|kakaotalk)/i.test(text) || /^[0-9a-f]{8}-?[0-9a-f-]{8,}$/i.test(text);

/**
 * What a file name says: "장유석.jpg" is a pupil, "3번 장유석_봄동산.jpg" a pupil and a title, "IMG_0312.jpg" nothing.
 * Only a whole word that is exactly one pupil's name counts, so 이유 is never found inside 이유식.
 */
export function readFileName(name: string, students: HangStudent[]): {title: string; studentId: string; artistName: string} {
  const base = name.replace(/\.[^.\s]{1,5}$/, '').normalize('NFC').trim();
  const whole = matchArtworkStudent(base, students);
  if (whole.studentId) return {title: '', studentId: whole.studentId, artistName: whole.artistName};
  // "12장유석" and "3번장유석" are how class photos are numbered.
  const pupil = (word: string) => matchArtworkStudent(word.replace(/^\d+번?/, ''), students);
  const words = base.split(/[\s_\-.,()[\]~·+]+/).filter(Boolean), hits = words.map(pupil).filter(match => match.studentId);
  const one = new Set(hits.map(hit => hit.studentId)).size === 1 ? hits[0] : null;
  if (!one) return {title: isCameraName(base) ? '' : line(base.replace(/_/g, ' '), TITLE_MAX), studentId: '', artistName: ''};
  const rest = words.filter(word => pupil(word).studentId !== one.studentId && !/^\d*(번|학년|반)?$/.test(word)).join(' ');
  return {title: isCameraName(rest) ? '' : line(rest, TITLE_MAX), studentId: one.studentId, artistName: one.artistName};
}

/** First pass over a batch. A photo with no title of its own takes the room's name, as homework works do. */
export function planItems(files: {id: string; name: string; takenOn?: string | null; hung?: boolean}[], students: HangStudent[], room: {title: string}, today: string): HangPlanItem[] {
  const taken = new Set<string>();
  return files.map(file => {
    const read = readFileName(file.name, students), linked = !!read.studentId && !taken.has(read.studentId);
    if (linked) taken.add(read.studentId);
    return {attachmentId: file.id, name: file.name, title: read.title || line(room.title, TITLE_MAX) || '작품', artistName: read.artistName, studentId: linked ? read.studentId : '', artworkDate: file.takenOn && validArtworkDate(file.takenOn) && file.takenOn <= today ? file.takenOn : today, replace: false, hung: file.hung === true};
  });
}
/** Names read off the pictures fill only what is still empty; a name that is one pupil's links the work, once. */
export function withNames<T extends HangItem>(items: T[], names: Record<string, string>, students: HangStudent[]): T[] {
  const taken = new Set(items.map(item => item.studentId).filter(Boolean));
  return items.map(item => {
    const name = line(names[item.attachmentId], ARTIST_MAX);
    if (!name || item.studentId || item.artistName) return item;
    const match = matchArtworkStudent(name, students), linked = !!match.studentId && !taken.has(match.studentId);
    if (linked) taken.add(match.studentId);
    return {...item, artistName: match.artistName, studentId: linked ? match.studentId : ''};
  });
}
/** One work per pupil: choosing a pupil for one photo takes them off any other in the batch. */
export function assign<T extends HangItem>(items: T[], attachmentId: string, student: HangStudent | null): T[] {
  return items.map(item => item.attachmentId === attachmentId ? {...item, studentId: student?.id ?? '', artistName: student?.name ?? '', replace: false}
    : student && item.studentId === student.id ? {...item, studentId: '', replace: false} : item);
}

export function hangRoom(value: unknown): HangRoom {
  const room = (value ?? {}) as Record<string, unknown>;
  if (typeof room.id === 'string' && ID.test(room.id)) return {id: room.id};
  const title = line(room.title, TITLE_MAX);
  if (typeof room.classId !== 'string' || !ID.test(room.classId)) throw new HangError('전시실을 골라 주세요.');
  if (!title) throw new HangError('새 전시실 이름을 적어 주세요.');
  return {classId: room.classId, title, ...(typeof room.theme === 'string' && room.theme ? {theme: room.theme} : {})};
}
export function hangIds(value: unknown, max = HANG_MAX): string[] {
  if (!Array.isArray(value) || !value.length || value.some(item => typeof item !== 'string' || !ID.test(item))) throw new HangError('사진을 골라 주세요.');
  const ids = [...new Set(value as string[])];
  if (ids.length > max) throw new HangError(`사진은 한 번에 ${max}장까지 걸 수 있어요.`);
  return ids;
}
/** The teacher's confirmed list. Repeated photos are refused; a pupil named twice keeps the first photo only. */
export function hangItems(value: unknown, today: string): HangItem[] {
  if (!Array.isArray(value)) throw new HangError('사진을 골라 주세요.');
  hangIds(value.map(item => (item as Record<string, unknown> | null)?.attachmentId));
  const seen = new Set<string>(), taken = new Set<string>();
  return value.map(raw => {
    const item = raw as Record<string, unknown>, attachmentId = String(item.attachmentId);
    if (seen.has(attachmentId)) throw new HangError('같은 사진이 두 번 들어 있어요.');
    seen.add(attachmentId);
    const title = line(item.title, TITLE_MAX), date = typeof item.artworkDate === 'string' ? item.artworkDate : today;
    if (!title) throw new HangError('작품 이름을 적어 주세요.');
    if (!validArtworkDate(date)) throw new HangError('날짜를 확인해 주세요.');
    const asked = typeof item.studentId === 'string' && ID.test(item.studentId) ? item.studentId : '', studentId = taken.has(asked) ? '' : asked;
    if (studentId) taken.add(studentId);
    return {attachmentId, title, artistName: line(item.artistName, ARTIST_MAX), studentId, artworkDate: date, replace: !!studentId && item.replace === true};
  });
}

/** Photos still to hang, in the teacher's order. */
export function pendingItems(job: Pick<HangJob, 'items' | 'done' | 'failed'>): HangItem[] {
  const over = new Set([...job.done, ...job.failed.map(row => row.attachmentId)]);
  return job.items.filter(item => !over.has(item.attachmentId));
}
export type HangResult = {attachmentId: string} & ({ok: true} | {ok: false; retry: boolean; reason: string} | {ok: false; block: true; reason: string});
/** Folds one request's results into the job. A passing trouble is tried again up to HANG_TRIES times before it counts as failed. */
export function settleHang(job: HangJob, results: HangResult[]): Pick<HangJob, 'done' | 'failed' | 'tries' | 'blocked'> {
  const done = new Set(job.done), failed = new Map(job.failed.map(row => [row.attachmentId, row.reason])), tries = {...job.tries};
  let blocked: string | null = null;
  for (const result of results) {
    const id = result.attachmentId;
    if (result.ok) {done.add(id); failed.delete(id); continue;}
    if (done.has(id)) continue;
    if ('block' in result) {blocked = result.reason; continue;}
    tries[id] = (tries[id] ?? 0) + 1;
    if (!result.retry || tries[id] >= HANG_TRIES) failed.set(id, result.reason);
  }
  return {done: job.items.map(item => item.attachmentId).filter(id => done.has(id)), failed: [...failed].filter(([id]) => !done.has(id)).map(([attachmentId, reason]) => ({attachmentId, reason})), tries, blocked};
}
export function hangState(key: string, job: HangJob): HangState {
  const byId = new Map(job.items.map(item => [item.attachmentId, item]));
  return {
    key, room: {id: job.room.id, title: job.room.title, className: job.room.className}, total: job.items.length, done: job.done.length, left: pendingItems(job).length, blocked: job.blocked,
    failed: job.failed.map(row => ({...row, title: byId.get(row.attachmentId)?.title ?? '', artistName: byId.get(row.attachmentId)?.artistName ?? ''})),
  };
}

/** The message is about a room, so its photos go up unread: Berry only needs their ids. */
export const aboutExhibition = (text: string) => /전시|걸어\s*(줘|주|놔|둬)|갤러리|미술관/.test(text);
