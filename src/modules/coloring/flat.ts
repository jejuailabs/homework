import {breathe, nearest, tidy} from './cut';

/**
 * AI 없이 사진을 색칠판으로: 색을 몇 가지로 눌러 펴고, 같은 색끼리 이어진 자리를 칸으로 삼아 그 둘레에 선을 긋는다.
 * 횟수에 들지 않는 방법이라 몇 번을 해도 비용이 없다. 꽃·동물처럼 색이 나뉜 사진에 잘 맞고, 복잡한 풍경은 모양이 뭉개진다.
 */
export type Level = 'easy' | 'normal' | 'fine';
const LEVELS: Record<Level, {colors: number; least: number; detail: number; step: number}> = {
  easy: {colors: 8, least: .0022, detail: .034, step: 7}, normal: {colors: 12, least: .0009, detail: .026, step: 5}, fine: {colors: 17, least: .0004, detail: .02, step: 3.6},
};

function blur(source: Float32Array, w: number, h: number, sigma: number) {
  const r = Math.ceil(sigma * 3), kernel = Float32Array.from({length: r * 2 + 1}, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), sum = kernel.reduce((a, b) => a + b, 0), mid = new Float32Array(source.length), out = new Float32Array(source.length);
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {let v = 0; for (let k = -r; k <= r; k++) v += source[y * w + Math.min(w - 1, Math.max(0, x + k))] * kernel[k + r]; mid[y * w + x] = v;}
  for (let y = 0; y < h; y++) for (let k = -r; k <= r; k++) {const from = Math.min(h - 1, Math.max(0, y + k)) * w, weight = kernel[k + r]; for (let x = 0; x < w; x++) out[y * w + x] += mid[from + x] * weight;}
  return out;
}
const blurred = (planes: Float32Array[], w: number, h: number) => planes.map(plane => blur(plane, w, h, 1.6));
/** 결은 눌러 펴고 윤곽은 남긴다: 네 귀퉁이 가운데 가장 고른 쪽의 평균을 쓴다. */
function soften(planes: Float32Array[], w: number, h: number, r: number) {
  const W = w + 1, sums = planes.map(plane => {const s = new Float64Array(W * (h + 1)); for (let y = 0; y < h; y++) {let row = 0; for (let x = 0; x < w; x++) {row += plane[y * w + x]; s[(y + 1) * W + x + 1] = s[y * W + x + 1] + row;}} return s;});
  const square = new Float64Array(W * (h + 1)), L = planes[0];
  for (let y = 0; y < h; y++) {let row = 0; for (let x = 0; x < w; x++) {row += L[y * w + x] ** 2; square[(y + 1) * W + x + 1] = square[y * W + x + 1] + row;}}
  const out = planes.map(() => new Float32Array(w * h)), box = (s: Float64Array, x0: number, y0: number, x1: number, y1: number) => s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = Infinity, pick = [0, 0, 1, 1];
    for (let q = 0; q < 4; q++) {
      const x0 = Math.max(0, q & 1 ? x : x - r), x1 = Math.min(w, (q & 1 ? x + r : x) + 1), y0 = Math.max(0, q & 2 ? y : y - r), y1 = Math.min(h, (q & 2 ? y + r : y) + 1), n = (x1 - x0) * (y1 - y0);
      const mean = box(sums[0], x0, y0, x1, y1) / n, vary = box(square, x0, y0, x1, y1) / n - mean * mean;
      if (vary < best) {best = vary; pick = [x0, y0, x1, y1];}
    }
    const n = (pick[2] - pick[0]) * (pick[3] - pick[1]);
    for (let p = 0; p < planes.length; p++) out[p][y * w + x] = box(sums[p], pick[0], pick[1], pick[2], pick[3]) / n;
  }
  return out;
}
function toLab(rgb: Uint8Array) {
  const n = rgb.length / 3, L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), linear = Float32Array.from({length: 256}, (_, v) => {const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;}), f = (t: number) => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const r = linear[rgb[o]], g = linear[rgb[o + 1]], b = linear[rgb[o + 2]], x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b), z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089);
    L[i] = 116 * y - 16; A[i] = 500 * (x - y); B[i] = 200 * (y - z);
  }
  return [L, A, B];
}
/** 늘 같은 사진에서 같은 칸이 나오도록 정해진 차례로 색을 고른다. */
function palette([L, A, B]: Float32Array[], colors: number) {
  const points: number[] = []; for (let i = 0; i < L.length; i += 23) points.push(i);
  let seed = 7; const random = () => {seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff;};
  const gap = (i: number, c: number[]) => ((L[i] - c[0]) * .8) ** 2 + (A[i] - c[1]) ** 2 + (B[i] - c[2]) ** 2, centres = [[L[points[0]], A[points[0]], B[points[0]]]];
  while (centres.length < colors) {
    const far = points.map(i => Math.min(...centres.map(c => gap(i, c)))), sum = far.reduce((a, b) => a + b, 0); let at = random() * sum, k = 0;
    while (k < far.length - 1 && (at -= far[k]) > 0) k++;
    centres.push([L[points[k]], A[points[k]], B[points[k]]]);
  }
  for (let turn = 0; turn < 12; turn++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const i of points) {let best = 0, near = Infinity; for (let c = 0; c < centres.length; c++) {const d = gap(i, centres[c]); if (d < near) {near = d; best = c;}} const s = sums[best]; s[0] += L[i]; s[1] += A[i]; s[2] += B[i]; s[3] += 1;}
    sums.forEach((s, c) => {if (s[3]) centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];});
  }
  return Uint8Array.from(L, (_, i) => {let best = 0, near = Infinity; for (let c = 0; c < centres.length; c++) {const d = gap(i, centres[c]); if (d < near) {near = d; best = c;}} return best;});
}
/** 둘레가 들쭉날쭉하지 않게, 이웃에서 가장 많은 쪽을 따른다. `only`는 살펴볼 자리. */
function vote(ids: Int32Array, w: number, h: number, r: number, only: (i: number) => boolean) {
  let top = 0; for (const id of ids) if (id > top) top = id;
  const out = ids.slice(), count = new Int32Array(top + 1), seen: number[] = [], wide = Int32Array.from({length: r * 2 + 1}, (_, k) => Math.floor(Math.sqrt(r * r + 1 - (k - r) ** 2)));
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    if (!only(i)) continue;
    let best = ids[i], most = 0; seen.length = 0;
    for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) {
      const reach = wide[v - y + r], to = v * w + Math.min(w - 1, x + reach);
      for (let at = v * w + Math.max(0, x - reach); at <= to; at++) {const id = ids[at], n = ++count[id]; if (n === 1) seen.push(id); if (n > most) {most = n; best = id;}}
    }
    for (const id of seen) count[id] = 0;
    out[i] = best;
  }
  return out;
}
const differs = (ids: Int32Array, w: number, i: number) => i % w > 0 && ids[i] !== ids[i - 1] || i >= w && ids[i] !== ids[i - w];
function pieces(ids: ArrayLike<number>, w: number, h: number) {
  const label = new Int32Array(ids.length), queue = new Int32Array(ids.length), size = [0]; let n = 0;
  for (let s = 0; s < ids.length; s++) {
    if (label[s]) continue;
    n += 1; let head = 0, tail = 0; queue[tail++] = s; label[s] = n;
    while (head < tail) {const at = queue[head++], x = at % w, go = (to: number) => {if (!label[to] && ids[to] === ids[s]) {label[to] = n; queue[tail++] = to;}}; if (x) go(at - 1); if (x < w - 1) go(at + 1); if (at >= w) go(at - w); if (at < w * (h - 1)) go(at + w);}
    size.push(tail);
  }
  return {label, size};
}

/** 하늘이나 흐린 배경처럼 빛깔이 천천히 바뀌는 자리는 색이 나뉘어도 한 칸이다: 맞닿은 데의 색 차이가 작으면 합친다. */
function join(label: Int32Array, lab: Float32Array[], w: number, h: number, step: number) {
  const met = new Map<number, [number, number]>(), N = 1 << 20, at = (x: number, y: number) => Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x));
  const meet = (i: number, j: number, p: number, q: number) => {
    const a = label[i], b = label[j]; if (a === b) return;
    const key = a < b ? a * N + b : b * N + a, gap = Math.hypot(lab[0][p] - lab[0][q], lab[1][p] - lab[1][q], lab[2][p] - lab[2][q]), sum = met.get(key);
    if (sum) {sum[0] += gap; sum[1] += 1;} else met.set(key, [gap, 1]);
  };
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {if (x) meet(i, i - 1, at(x + 3, y), at(x - 4, y)); if (y) meet(i, i - w, at(x, y + 3), at(x, y - 4));}
  const root = new Map<number, number>(), find = (i: number) => {let to = i; while (root.has(to)) to = root.get(to)!; return to;};
  for (const [key, [sum, n]] of [...met].sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1])) {if (sum / n >= step) break; const a = find(Math.floor(key / N)), b = find(key % N); if (a !== b) root.set(b, a);}
  return label.map(id => find(id));
}

/** `rgb`는 선 그림 크기의 절반(w×h)으로 줄인 사진. 선 그림(W×H = 두 배)과 칸 번호를 돌려준다. */
export async function flatten(rgb: Uint8Array, w: number, h: number, level: Level) {
  const {colors, least, detail} = LEVELS[level], lab = toLab(rgb), once = soften(lab, w, h, level === 'fine' ? 3 : 5);
  await breathe();
  const smooth = soften(once, w, h, level === 'easy' ? 6 : 4);
  await breathe();
  let ids: Int32Array = Int32Array.from(palette(smooth, colors));
  for (let turn = 0; turn < 2; turn++) {await breathe(); ids = vote(ids, w, h, 4, () => true);}
  await breathe();
  let {label, size} = pieces(ids, w, h); const small = w * h * least;
  // 너무 작은 조각은 둘레의 큰 칸이 나눠 갖는다
  if (size.some((area, i) => i > 0 && area >= small)) {const {from} = nearest(i => size[label[i]] >= small, w, h); label = label.map((id, i) => size[id] >= small ? id : label[from[i]]);}
  await breathe();
  label = join(label, blurred(lab, w, h), w, h, LEVELS[level].step);
  const W = w * 2, H = h * 2; let big: Int32Array = new Int32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) big[y * W + x] = label[(y >> 1) * w + (x >> 1)];
  for (let turn = 0; turn < 2; turn++) {await breathe(); const near = nearest(i => differs(big, W, i), W, H).dist; await breathe(); big = vote(big, W, H, 5, i => near[i] < 26);}
  const edge = new Float32Array(W * H); for (let i = 0; i < edge.length; i++) if (differs(big, W, i)) edge[i] = 1;
  // 칸을 나누지 않는 가는 선: 눈·코·결처럼 모양을 알아보게 하는 밝기의 골
  const L = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) L[y * W + x] = lab[0][(y >> 1) * w + (x >> 1)] / 100;
  await breathe();
  const narrow = blur(L, W, H, 2.2);
  await breathe();
  const wide = blur(L, W, H, 3.8);
  await breathe();
  const border = blur(edge, W, H, .95), paper = new Float32Array(W * H), fine = new Uint8Array(W * H);
  for (let i = 0; i < fine.length; i++) fine[i] = wide[i] - narrow[i] > detail ? 1 : 0;
  const {label: stroke, size: long} = pieces(fine, W, H);
  for (let i = 0; i < paper.length; i++) {const line = Math.min(1, border[i] * 2.4), hair = fine[i] && long[stroke[i]] > 60 ? Math.min(.8, (wide[i] - narrow[i] - detail) * 40) : 0; paper[i] = 1 - Math.max(line, hair);}
  return {paper, label: tidy(big), w: W, h: H};
}
