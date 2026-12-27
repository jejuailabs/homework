/**
 * 누구일까요? — guess a classmate from a sliver of their photo.
 * Pure rules only: how much of the photo each stage shows, in puzzle tiles or through a keyhole.
 * Photos never leave the device: they live in memory for one game and are gone when the tool closes.
 */
export type Mode = 'puzzle' | 'keyhole';
export type Level = 'hard' | 'ultra';
export const STAGES = 5;
export const MAX_PHOTOS = 40;
export const STAGE_NAMES = ['아주 살짝', '힌트 하나 더', '슬쩍 보기', '거의 다 왔어요', '마지막 추리'] as const;

type LevelRule = {label: string; cols: number; tiles: number[]; keyhole: number[]; shift: number[]; gray: number[]; blur: number[]};
/** Index 0 is stage 1. `tiles` is how many tiles are open, `keyhole` the hole's radius as a share of the photo's width. */
export const LEVELS: Record<Level, LevelRule> = {
  hard: {label: '어려움', cols: 4, tiles: [1, 2, 4, 7, 11], keyhole: [.06, .10, .16, .24, .32], shift: [1, .75, .45, .15, 0], gray: [0, 0, 0, 0, 0], blur: [0, 0, 0, 0, 0]},
  ultra: {label: '초고난도', cols: 6, tiles: [1, 2, 4, 8, 15], keyhole: [.04, .065, .10, .17, .26], shift: [1, .78, .55, .32, 0], gray: [100, 100, 70, 0, 0], blur: [2.5, 1.5, .8, .3, 0]},
};

export type Spot = {x: number; y: number};
/** Where the hole starts, around the face rather than on it: hair, ears, cheeks, chin, collar. Units are face widths and heights. */
const ANCHORS: [number, number][] = [[-.58, -.42], [.58, -.42], [0, -.6], [-.6, .02], [.6, .02], [-.52, .4], [.52, .4], [0, .62], [-.34, .86], [.34, .86]];
const FACE = {w: .45, h: .35};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Tiles in the order they open: far from the face first, a little shuffled, so the eyes and mouth stay hidden longest. */
export function tileOrder(face: Spot, cols: number, random = Math.random): number[] {
  const far = (k: number) => Math.hypot((k % cols + .5) / cols - face.x, (Math.floor(k / cols) + .5) / cols - face.y);
  const rest = Array.from({length: cols * cols}, (_, k) => k).sort((a, b) => far(b) - far(a)), order: number[] = [];
  // Mostly the farthest tile, sometimes one of the next few: each game opens differently.
  const weights = [1, .6, .34, .18, .09];
  while (rest.length) {
    const pool = weights.slice(0, rest.length), total = pool.reduce((sum, value) => sum + value, 0);
    let roll = random() * total, pick = 0;
    while (pick < pool.length - 1 && (roll -= pool[pick]) > 0) pick++;
    order.push(rest.splice(pick, 1)[0]);
  }
  return order;
}

/** A starting offset from the face centre for the keyhole, picked once per photo. */
export function keyholeStart(face: Spot, random = Math.random): Spot {
  const [ax, ay] = ANCHORS[Math.floor(random() * ANCHORS.length)];
  const x = clamp(face.x + (ax + (random() - .5) * .07) * FACE.w, .07, .93), y = clamp(face.y + (ay + (random() - .5) * .07) * FACE.h, .07, .93);
  return {x: x - face.x, y: y - face.y};
}

/** Where the keyhole sits at a stage: it walks from its start toward the face. */
export function keyholeAt(face: Spot, start: Spot, level: Level, stage: number, revealed: boolean): Spot {
  const shift = revealed ? 0 : LEVELS[level].shift[stage - 1] ?? 0;
  return {x: clamp(face.x + start.x * shift, .04, .96), y: clamp(face.y + start.y * shift, .04, .96)};
}

export function shuffled<T>(list: T[], random = Math.random): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]];}
  return out;
}
