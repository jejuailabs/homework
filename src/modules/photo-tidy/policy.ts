/** 사진 다듬기: how one photo is cut, turned and cleared. `corners` are four x,y pairs as fractions, clockwise from the top left. */
export type Recipe = {corners: number[] | null; turn: 0 | 1 | 2 | 3; clear: 0 | 1 | 2};
export type Trust = 'sure' | 'check' | 'none' | 'saved';
export type TidyRow = {key: string; title: string; who: string; room: string; done: boolean};
export type TidyList = {classId: string; className: string; items: TidyRow[]; videos: number};
export type Scanned = {key: string; before: string; full: string; after: string; recipe: Recipe; trust: Trust; ratio: number; error?: boolean};
export type Outcome = {key: string; ok: boolean; message?: string; after?: string};

export const SCAN_BATCH = 12, APPLY_BATCH = 3, RESTORE_BATCH = 10;
export const PLAIN: Recipe = {corners: null, turn: 0, clear: 0};
export class TidyInputError extends Error {}
const fail = (message: string): never => {throw new TidyInputError(message);};
export const changes = (r: Recipe) => !!r.corners || r.turn !== 0 || r.clear !== 0;

/** A cut must be a real four-sided area: corners in order, inside the photo, not folded over. */
export function validCorners(c: number[]) {
  if (c.length !== 8 || !c.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) return false;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay, bx, by, dx, dy] = [0, 1, 2].flatMap(k => [c[(i + k) % 4 * 2], c[(i + k) % 4 * 2 + 1]]);
    if ((bx - ax) * (dy - by) - (by - ay) * (dx - bx) <= 1e-4) return false;
    area += ax * by - bx * ay;
  }
  return area / 2 >= .03;
}
export function recipeOf(value: unknown): Recipe {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('다듬을 내용을 확인해 주세요.');
  const v = value as Record<string, unknown>;
  if (![0, 1, 2, 3].includes(v.turn as number) || ![0, 1, 2].includes(v.clear as number)) return fail('다듬을 내용을 확인해 주세요.');
  if (v.corners !== null && (!Array.isArray(v.corners) || !validCorners(v.corners as number[]))) return fail('자를 곳을 다시 맞춰 주세요. 네 모서리가 서로 엇갈리면 안 돼요.');
  return {corners: v.corners === null ? null : (v.corners as number[]).map(n => Math.round(n * 1e5) / 1e5), turn: v.turn as Recipe['turn'], clear: v.clear as Recipe['clear']};
}
export function keysOf(value: unknown, limit: number): string[] {
  if (!Array.isArray(value) || !value.length || value.length > limit || !value.every(k => typeof k === 'string' && /^[\w-]{1,128}:[\w-]{1,128}$/.test(k)) || new Set(value).size !== value.length) return fail('작품을 다시 골라 주세요.');
  return value as string[];
}
/** What is ticked at first: only photos whose paper was found for certain, or that need clearing and nothing else. */
export const pickedAtFirst = (s: Pick<Scanned, 'trust' | 'recipe'>) => (s.trust === 'sure' || s.trust === 'none') && changes(s.recipe);
