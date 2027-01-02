import type {Level} from './flat';
import type {Shape} from './engine/size';

/** 컬러링의 약속. 저장소도 화면도 모르는 순수한 판단만 둔다. */
export class ColoringError extends Error {}
/** AI 선그림은 선생님당 열 장까지 기본으로 쓴다. 반에 나눠 줄 때 한 장으로 센다. 빠른 색칠판은 세지 않는다. */
export const FREE_SHEETS = 10;
/** 마음에 들 때까지 다시 그리기: 도안 하나에 첫 그림과 세 번 더. */
export const DRAWS_PER_SHEET = 4;
export const LEVELS: {id: Level; name: string}[] = [{id: 'easy', name: '큼직하게'}, {id: 'normal', name: '보통'}, {id: 'fine', name: '촘촘하게'}];
export const MAX_TITLE = 30, MAX_PHOTO = 15 * 1024 * 1024, MAX_WORK = 8 * 1024 * 1024, MAX_SHEETS = 60, HANG_STEP = 6;
/** 그리는 중인 채로 이만큼 지나면 끊긴 것으로 본다. */
export const DRAW_STALE_MS = 5 * 60_000;
/** 이보다 칸이 적으면 도안이 되지 않은 것이다. */
export const MIN_CELLS = 6;

export type Method = 'ai' | 'simple';
export type Files = {line: string; map: string; small: string};
export type SheetDoc = {
  ownerUid: string; title: string; shape: Shape; photo: string; photoSize: number; status: 'waiting' | 'drawing' | 'ready' | 'failed'; error: string | null;
  method: Method | null; level: Level; files: Files | null; cells: number; draws: number; charged: boolean; drawId: string | null; drawingAt: string | null; drawing: {method: Method; level: Level} | null;
  createdAt: string; updatedAt: string; deletedAt: string | null;
};
export type TaskDoc = {
  ownerUid: string; classId: string; title: string; sheetId: string | null; bookId: string | null; shape: Shape; files: Files | null; cells: number;
  status: 'open' | 'closed'; room: {id: string; title: string} | null; board: {id: string; title: string} | null; createdAt: string; updatedAt: string; deletedAt: string | null;
};
export type WorkDoc = {
  ownerUid: string; classId: string; taskId: string; studentId: string; drops: string; progress: number; status: 'drawing' | 'done'; image: string | null; thumb: string | null; imageId: string | null;
  doneAt: string | null; hung: {roomId: string; imageId: string; sources: string[]} | null; posted: {boardId: string; imageId: string} | null; createdAt: string; updatedAt: string;
};
export type QuotaDoc = {used?: number; attempts?: number; extra?: number};
export type Quota = {limit: number; used: number; left: number; triesLeft: number};

const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
export function quotaOf(data: QuotaDoc | undefined): Quota {
  const limit = FREE_SHEETS + count(data?.extra), used = Math.min(count(data?.used), limit);
  return {limit, used, left: limit - used, triesLeft: Math.max(0, limit * DRAWS_PER_SHEET - count(data?.attempts))};
}
/** AI로 그려도 되는지. 안 되면 까닭을 돌려준다. 이미 센 도안은 남은 장수와 상관없이 다시 그릴 수 있다. */
export function drawBlock(sheet: Pick<SheetDoc, 'draws' | 'charged'>, quota: Quota): string | null {
  if (sheet.draws >= DRAWS_PER_SHEET) return `한 도안은 ${DRAWS_PER_SHEET}번까지 그릴 수 있어요. 새 도안을 만들어 주세요.`;
  if (!sheet.charged && !quota.left) return `AI 도안 ${quota.limit}개를 다 썼어요. 빠른 색칠판과 기본 도안은 계속 쓸 수 있어요.`;
  if (!quota.triesLeft) return 'AI로 그려 볼 수 있는 횟수를 다 썼어요. 빠른 색칠판과 기본 도안은 계속 쓸 수 있어요.';
  return null;
}
/** 나눠 줄 때 한 장으로 세는가. */
export const costsOne = (sheet: Pick<SheetDoc, 'method' | 'charged'>) => sheet.method === 'ai' && !sheet.charged;
export const isStale = (sheet: Pick<SheetDoc, 'status' | 'drawingAt'>, now: number) => sheet.status === 'drawing' && now - Date.parse(sheet.drawingAt ?? '') > DRAW_STALE_MS;

export function titleInput(value: unknown): string {
  const title = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!title || [...title].length > MAX_TITLE) throw new ColoringError(`이름을 ${MAX_TITLE}자 안으로 적어 주세요.`);
  return title;
}
export function levelInput(value: unknown): Level {
  if (value !== 'easy' && value !== 'normal' && value !== 'fine') throw new ColoringError('칸 크기를 골라 주세요.');
  return value;
}
export function methodInput(value: unknown): Method {
  if (value !== 'ai' && value !== 'simple') throw new ColoringError('그림 바꾸는 방법을 골라 주세요.');
  return value;
}
export function sizeInput(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) throw new ColoringError('사진이 너무 커요. 더 작은 사진으로 올려 주세요.');
  return value;
}
export function progressInput(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ColoringError('입력 내용을 확인해 주세요.');
  return Math.min(100, Math.max(0, Math.round(value)));
}
/** AI 그림을 칸으로 나눌 때: 어린 반일수록 작은 칸을 이웃에 더 많이 붙인다. */
export const cutFor: Record<Level, {small: number; hole: number}> = {easy: {small: 360, hole: 2000}, normal: {small: 150, hole: 1000}, fine: {small: 95, hole: 700}};
export const workKey = (taskId: string, studentId: string) => `${taskId}_${studentId}`;
/** 걸거나 올릴 그림: 다 했다고 낸 것 가운데 아직 그 자리에 없는 그림. */
export const toHang = <T extends Pick<WorkDoc, 'status' | 'image' | 'imageId' | 'hung'>>(works: T[], roomId: string) => works.filter(work => work.status === 'done' && work.image && !(work.hung?.roomId === roomId && work.hung.imageId === work.imageId));
export const toPost = <T extends Pick<WorkDoc, 'status' | 'image' | 'imageId' | 'posted'>>(works: T[], boardId: string) => works.filter(work => work.status === 'done' && work.image && !(work.posted?.boardId === boardId && work.posted.imageId === work.imageId));
