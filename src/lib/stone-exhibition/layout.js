/** Frames per room besides the main slide: a whole class, so one topic never spills into a second room. */
export const STONE_PAGE_SIZE = 30;

// Clear plaster between the basalt piers, as [wall, from, to, frames] in the wall's own left-to-right metres.
// Walls run clockwise from the one facing the visitor; wall 2 also holds the way out.
const RUNS = [[0, -2.26, -.08, 2], [0, .86, 5.80, 4], [1, -3.96, -.06, 3], [1, .64, 4.04, 3], [2, -5.54, -.10, 4], [2, 2.70, 5.80, 2], [3, -3.96, -.06, 3], [3, .64, 4.04, 3]];
const FRAME_W = 1.16, FRAME_H = 1.24, EYE = 1.80;
// Works past the 24th hang in pairs, one above the other, on the wide bay of each side wall. No other frame moves or shrinks.
const PAIRED = [2, 6], PAIR_H = .90, UPPER = 2.62, LOWER = 1.31;

/**
 * Where each of `count` works hangs, in the order visitors walk past them.
 * @returns {{wall: number, x: number, y: number, maxWidth: number, maxHeight: number}[]}
 */
export function stoneSlots(count) {
  const single = RUNS.reduce((sum, run) => sum + run[3], 0), slots = [];
  let extra = Math.max(0, count - single);
  RUNS.forEach(([wall, from, to, frames], run) => {
    // Paired bays fill the left wall and the right wall evenly.
    const pairs = extra && PAIRED.includes(run) ? Math.min(frames, run === PAIRED[0] ? Math.ceil(extra / 2) : extra) : 0, cell = (to - from) / frames;
    if (pairs) extra -= pairs;
    for (let i = 0; i < frames && slots.length < count; i++) {
      const place = {wall, x: from + cell * (i + .5), maxWidth: Math.min(FRAME_W, cell - .13)};
      if (i < pairs) slots.push({...place, y: UPPER, maxHeight: PAIR_H}, {...place, y: LOWER, maxHeight: PAIR_H});
      else slots.push({...place, y: EYE, maxHeight: FRAME_H});
    }
  });
  return slots;
}
