/** Hangs works on one wall: every work whole, all frames the same height, as large as the wall allows. */
export const WALL_CAPACITY = 25;

/** Parts of a hung work, as a share of its frame height. */
export const FRAME_EDGE = .1, LAMP_SPACE = .15, NAME_SPACE = .18, GAP_X = .14, GAP_Y = .05;
/** A lone work keeps some wall around it. */
const MAX_HEIGHT = .66;

export type HungWork = {index: number; x: number; y: number; width: number; height: number};

/** Splits works over as few walls as hold them, evenly, so the last wall is never one lonely frame. */
export function wallPages(count: number): {start: number; end: number}[] {
  const total = Math.max(0, Math.floor(count)), pages = Math.max(1, Math.ceil(total / WALL_CAPACITY));
  const base = Math.floor(total / pages), extra = total % pages;
  let start = 0;
  return Array.from({length: pages}, (_, page) => {const end = start + base + (page < extra ? 1 : 0), item = {start, end}; start = end; return item;});
}

/** Width of a framed work whose frame is 1 high. Very long or tall pictures are held to a sane frame. */
const frameWidth = (aspect: number | undefined) => {
  const safe = aspect && Number.isFinite(aspect) && aspect > 0 ? Math.min(2.2, Math.max(.5, aspect)) : 4 / 3;
  return safe * (1 - FRAME_EDGE * 2) + FRAME_EDGE * 2;
};
const rowWidth = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0) + Math.max(0, widths.length - 1) * GAP_X;

/** Cuts the works, in order, into exactly `rows` rows whose widest row is as narrow as possible. */
function cutRows(widths: number[], rows: number): number[][] {
  const fill = (limit: number) => {
    const out: number[][] = [[]];
    let used = 0;
    widths.forEach((width, index) => {
      const next = used + (used ? GAP_X : 0) + width, left = widths.length - index, row = out[out.length - 1];
      if (row.length && (next > limit + 1e-9 || left === rows - out.length)) {out.push([index]); used = width;}
      else {row.push(index); used = next;}
    });
    return out;
  };
  let low = Math.max(...widths), high = rowWidth(widths);
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2, cut = fill(middle);
    if (cut.length <= rows && cut.every(row => rowWidth(row.map(index => widths[index])) <= middle + 1e-6)) high = middle; else low = middle;
  }
  return fill(high);
}

export function hangWorks(aspects: (number | undefined)[], width: number, height: number): HungWork[] {
  if (!aspects.length || width <= 0 || height <= 0) return [];
  const widths = aspects.map(frameWidth), unit = 1 + LAMP_SPACE + NAME_SPACE;
  let best: {size: number; rows: number[][]} | null = null;
  for (let count = 1; count <= Math.min(6, aspects.length); count++) {
    const rows = cutRows(widths, count), widest = Math.max(...rows.map(row => rowWidth(row.map(index => widths[index]))));
    const size = Math.min(height / (rows.length * unit + (rows.length - 1) * GAP_Y), width / widest, height * MAX_HEIGHT);
    if (!best || size > best.size + 1e-6) best = {size, rows};
  }
  const {size, rows} = best!, block = size * (rows.length * unit + (rows.length - 1) * GAP_Y);
  let top = (height - block) / 2;
  const hung: HungWork[] = [];
  for (const row of rows) {
    let left = (width - rowWidth(row.map(index => widths[index])) * size) / 2;
    for (const index of row) {
      hung.push({index, x: left, y: top + LAMP_SPACE * size, width: widths[index] * size, height: size});
      left += (widths[index] + GAP_X) * size;
    }
    top += (unit + GAP_Y) * size;
  }
  return hung;
}
