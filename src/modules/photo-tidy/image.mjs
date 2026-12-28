// Finds the sheet of paper in a photo, straightens it and clears a hazy picture. Plain arithmetic on RGB pixels: no AI, no network.
// A picture is {data, width, height} with three bytes a pixel. Corners are fractions of the photo, from top left clockwise.
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const luma = (d, i) => d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114;
const chroma = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
/** Paper under room light: bright and close to grey, a little yellow allowed. */
const paperLike = (r, g, b, least = 120) => {const y = r * .299 + g * .587 + b * .114; return y > least && chroma(r, g, b) < 26 + y * .1;};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Long pixel loops are written as steps: `atOnce` runs them through, and render.mjs lets other requests in between. */
export const atOnce = steps => {for (;;) {const {done, value} = steps.next(); if (done) return value;}};
export const quadArea = q => Math.abs(q.reduce((n, p, i) => {const r = q[(i + 1) % q.length]; return n + p[0] * r[1] - r[0] * p[1];}, 0)) / 2;

function* smooth({data, width: w, height: h}) {
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    if (y % 32 === 31) yield;
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let sum = 0, n = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {sum += data[(v * w + u) * 3 + c]; n++;}
      out[(y * w + x) * 3 + c] = sum / n;
    }
  }
  return out;
}
/** The few colours along the edge of the photo. Brightness counts less than colour, because shadows fall on desks. */
function edgeColours(px, w, h) {
  const band = Math.max(2, Math.round(Math.min(w, h) * .015)), points = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < band || y < band || x >= w - band || y >= h - band) {const i = (y * w + x) * 3; points.push([px[i], px[i + 1], px[i + 2]]);}
  points.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  let centres = [.05, .3, .6, .95].map(p => points[Math.floor((points.length - 1) * p)].slice()), groups = [];
  for (let round = 0; round < 8; round++) {
    groups = centres.map(() => []);
    for (const p of points) {let best = 0, d = Infinity; centres.forEach((c, k) => {const v = gap(p, c); if (v < d) {d = v; best = k;}}); groups[best].push(p);}
    centres = centres.map((c, k) => groups[k].length ? [0, 1, 2].map(j => groups[k].reduce((n, p) => n + p[j], 0) / groups[k].length) : c);
  }
  return centres.map((c, k) => ({c, share: groups[k].length / points.length, spread: groups[k].length ? Math.sqrt(groups[k].reduce((n, p) => n + gap(p, c) ** 2, 0) / groups[k].length) : 0})).filter(g => g.share > .04);
}
function gap(a, b) {
  const ya = a[0] * .299 + a[1] * .587 + a[2] * .114, yb = b[0] * .299 + b[1] * .587 + b[2] * .114;
  return Math.hypot((ya - yb) * .7, (a[0] - ya - b[0] + yb) * 1.1, (a[2] - ya - b[2] + yb) * 1.1);
}
function hullOf(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = list => {const out = []; for (const p of list) {while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p);} out.pop(); return out;};
  return [...half(points), ...half(points.slice().reverse())];
}
/** Drops hull sides one at a time, always the one whose removal adds the least area, until four are left. */
function fourSides(hull) {
  let p = hull.slice();
  while (p.length > 4) {
    let best = null;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], d = p[(i + 2) % p.length];
      const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]);
      if (Math.abs(den) < 1e-6) continue;
      const s = (a[0] * b[1] - a[1] * b[0]), t = (c[0] * d[1] - c[1] * d[0]), x = [(s * (c[0] - d[0]) - (a[0] - b[0]) * t) / den, (s * (c[1] - d[1]) - (a[1] - b[1]) * t) / den];
      // The new corner must lie beyond the removed side, in the direction both neighbours run.
      if ((x[0] - b[0]) * (b[0] - a[0]) + (x[1] - b[1]) * (b[1] - a[1]) < -1e-6 || (x[0] - c[0]) * (c[0] - d[0]) + (x[1] - c[1]) * (c[1] - d[1]) < -1e-6) continue;
      const added = Math.abs(cross(b, c, x)) / 2;
      if (!best || added < best.added) best = {added, i, x};
    }
    if (!best) return null;
    const next = (best.i + 1) % p.length;
    p[best.i] = best.x; p.splice(next, 1);
  }
  return p.length === 4 ? p : null;
}
/** Starts at the corner nearest the top left and runs clockwise on screen. */
function inOrder(q) {
  const turn = q.reduce((n, p, i) => {const r = q[(i + 1) % 4]; return n + p[0] * r[1] - r[0] * p[1];}, 0) > 0 ? q.slice() : q.slice().reverse();
  let first = 0; turn.forEach((p, i) => {if (p[0] + p[1] < turn[first][0] + turn[first][1]) first = i;});
  return [0, 1, 2, 3].map(i => turn[(first + i) % 4]);
}

/** Works on a small copy (480px is plenty). `sure` corners may be used as they are; `check` ones are shown to the teacher first. */
export const findPaper = image => atOnce(findPaperSteps(image));
export function* findPaperSteps(image) {
  const {width: w, height: h} = image, none = {corners: null, trust: 'none'};
  if (w < 60 || h < 60) return none;
  const px = yield* smooth(image), groups = edgeColours(px, w, h), isPaper = g => paperLike(...g.c);
  yield;
  // Paper that runs out of the photo is on the edge too; it is not the desk as long as something else is.
  const other = groups.filter(g => !isPaper(g)).reduce((n, g) => n + g.share, 0), desk = other >= .3 ? groups.filter(g => !isPaper(g)) : groups;
  const limits = desk.map(g => clamp(g.spread * 2.4, 13, 26)), out = new Uint8Array(w * h), queue = new Int32Array(w * h);
  let tail = 0;
  const isDesk = i => {const p = [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]]; return desk.some((g, k) => gap(p, g.c) < limits[k]);};
  const visit = i => {if (!out[i] && isDesk(i)) {out[i] = 1; queue[tail++] = i;}};
  for (let x = 0; x < w; x++) {visit(x); visit((h - 1) * w + x);}
  for (let y = 0; y < h; y++) {visit(y * w); visit(y * w + w - 1);}
  for (let head = 0; head < tail; head++) {const i = queue[head], x = i % w; if (x) visit(i - 1); if (x < w - 1) visit(i + 1); if (i >= w) visit(i - w); if (i < w * (h - 1)) visit(i + w);}
  yield;
  // Erode by two pixels so a pencil or a cable touching the sheet lets go, then keep the largest piece.
  const r = 2, solid = new Uint8Array(w * h), run = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {let ok = 1; for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r) && ok; u++) ok = out[y * w + u] ? 0 : 1; run[y * w + x] = ok;}
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {let ok = 1; for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r) && ok; v++) ok = run[v * w + x]; solid[y * w + x] = ok;}
  yield;
  const mark = new Int32Array(w * h); let best = 0, size = 0, label = 0;
  for (let s = 0; s < w * h; s++) if (solid[s] && !mark[s]) {
    label++; tail = 0; queue[tail++] = s; mark[s] = label;
    for (let head = 0; head < tail; head++) {const i = queue[head], x = i % w; for (const n of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (n >= 0 && n < w * h && solid[n] && !mark[n]) {mark[n] = label; queue[tail++] = n;}}
    if (tail > size) {size = tail; best = label;}
  }
  if (size < w * h * .08) return none;
  const rim = [], grow = r + .5;
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (mark[y * w + x] === best) {if (a < 0) a = x; b = x;}
    if (a >= 0) for (const x of [a, b]) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rim.push([clamp(x + .5 + dx * grow, 0, w), clamp(y + .5 + dy * grow, 0, h)]);
  }
  const hull = hullOf(rim), four = hull.length > 3 && fourSides(hull);
  if (!four) return none;
  const q = inOrder(four.map(p => [clamp(p[0], 0, w), clamp(p[1], 0, h)])), area = quadArea(q);
  const share = area / (w * h), fit = quadArea(hull) / Math.max(1, area), full = size / Math.max(1, area);
  if (share < .12 || share > .975) return none;
  const side = q.map((p, i) => dist(p, q[(i + 1) % 4])), ratio = Math.min(side[0], side[2]) / Math.max(side[0], side[2]), ratio2 = Math.min(side[1], side[3]) / Math.max(side[1], side[3]);
  const bend = Math.max(...q.map((p, i) => {const a = q[(i + 3) % 4], b = q[(i + 1) % 4], v = ((a[0] - p[0]) * (b[0] - p[0]) + (a[1] - p[1]) * (b[1] - p[1])) / Math.max(1e-6, dist(a, p) * dist(b, p)); return Math.abs(90 - Math.acos(clamp(v, -1, 1)) * 180 / Math.PI);}));
  // Along each side: is there really a step from desk to sheet, and is the sheet's margin paper?
  let steps = 0, looked = 0, paper = 0, weakest = 1, onEdge = 0, around = 0, blurred = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], n = [-(b[1] - a[1]) / (side[i] || 1), (b[0] - a[0]) / (side[i] || 1)]; let hit = 0, seen = 0, pale = 0;
    for (let k = 1; k < 24; k++) {
      const x = a[0] + (b[0] - a[0]) * k / 24, y = a[1] + (b[1] - a[1]) * k / 24, at = d => [Math.floor(x + n[0] * d), Math.floor(y + n[1] * d)], [ix, iy] = at(5), [ox, oy] = at(-5);
      if (ox < 0 || oy < 0 || ox >= w || oy >= h || ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      const p = (iy * w + ix) * 3, o = (oy * w + ox) * 3, inside = [px[p], px[p + 1], px[p + 2]], outside = [px[o], px[o + 1], px[o + 2]];
      seen++; if (gap(inside, outside) > 11) hit++; if (paperLike(...inside) && luma(inside, 0) > luma(outside, 0) - 6) paper++; if (paperLike(...outside)) {around++; pale++;}
    }
    if (seen < 8) onEdge++; else {steps += hit; looked += seen; weakest = Math.min(weakest, hit / seen); blurred = Math.max(blurred, pale / seen);}
  }
  // A hair inside the found edge, so no thin line of desk stays around the picture.
  const mid = [0, 1].map(k => q.reduce((n, p) => n + p[k], 0) / 4), corners = q.map(p => [(p[0] + (mid[0] - p[0]) * .014) / w, (p[1] + (mid[1] - p[1]) * .014) / h]), step = looked ? steps / looked : 0, margin = looked ? paper / looked : 0;
  // A painted patch with paper all round it is the drawing itself, not a sheet on a desk.
  if (looked && around / looked > .5 && margin < .6) return none;
  if (fit < .88 || full < .7 || bend > 38 || ratio < .5 || ratio2 < .5 || step < .6 || onEdge > 2) return none;
  // A desk as pale as the paper can hide where the sheet ends, and a sheet that leaves the photo has no edge there: the teacher looks at those.
  const sure = fit > .95 && full > .915 && blurred < .5 && bend < 24 && ratio > .68 && ratio2 > .68 && step > .85 && weakest > .7 && margin > .72 && share > .2 && !onEdge;
  return {corners, trust: sure ? 'sure' : 'check'};
}

const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** The part inside the corners as a straight rectangle, then turned right by `turn` quarter turns. */
export const straighten = (image, corners, turn = 0) => atOnce(straightenSteps(image, corners, turn));
export function* straightenSteps(image, corners, turn = 0) {
  const {data, width: w, height: h} = image, plain = !corners || corners.every((p, i) => Math.abs(p[0] - FULL[i][0]) < .002 && Math.abs(p[1] - FULL[i][1]) < .002);
  let flat = image;
  if (!plain) {
    const q = corners.map(p => [p[0] * w, p[1] * h]), W = Math.max(16, Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2])))), H = Math.max(16, Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2]))));
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den, a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3, out = new Uint8ClampedArray(W * H * 3);
    for (let y = 0, o = 0; y < H; y++) {
      if (y % 32 === 31) yield;
      for (let x = 0; x < W; x++, o += 3) {
        const u = (x + .5) / W, v = (y + .5) / H, z = g * u + k * v + 1, px = clamp((a * u + b * v + x0) / z - .5, 0, w - 1), py = clamp((d * u + e * v + y0) / z - .5, 0, h - 1);
        const ix = Math.min(w - 2, px | 0), iy = Math.min(h - 2, py | 0), fx = px - ix, fy = py - iy, i = (iy * w + ix) * 3, j = i + w * 3;
        for (let c = 0; c < 3; c++) out[o + c] = (data[i + c] * (1 - fx) + data[i + 3 + c] * fx) * (1 - fy) + (data[j + c] * (1 - fx) + data[j + 3 + c] * fx) * fy;
      }
    }
    flat = {data: out, width: W, height: H};
  }
  const t = ((turn % 4) + 4) % 4;
  if (!t) return flat;
  const W = t === 2 ? flat.width : flat.height, H = t === 2 ? flat.height : flat.width, out = new Uint8ClampedArray(W * H * 3), s = flat.data, fw = flat.width, fh = flat.height;
  for (let y = 0, o = 0; y < H; y++) {
    if (y % 64 === 63) yield;
    for (let x = 0; x < W; x++, o += 3) {
      const i = (t === 1 ? (fh - 1 - x) * fw + y : t === 2 ? (fh - 1 - y) * fw + fw - 1 - x : x * fw + fw - 1 - y) * 3;
      out[o] = s[i]; out[o + 1] = s[i + 1]; out[o + 2] = s[i + 2];
    }
  }
  return {data: out, width: W, height: H};
}

const GRID = 16;
/** How bright the empty paper is in each part of the picture, and how much of the picture is empty paper. */
function light({data, width: w, height: h}) {
  const bins = Array.from({length: GRID * GRID}, () => []), sum = [0, 0, 0], step = Math.max(1, Math.floor(Math.sqrt(w * h / 60000))), all = new Uint32Array(256);
  let paper = 0, seen = 0;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {all[luma(data, (y * w + x) * 3) | 0]++; seen++;}
  const at = p => {let n = 0; for (let v = 0; v < 256; v++) {n += all[v]; if (n >= seen * p) return v;} return 255;};
  // In a dim photo the paper itself is grey, so what counts as bright follows the photo.
  const least = clamp(at(.985) * .62, 70, 120);
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = (y * w + x) * 3, l = luma(data, i);
    if (paperLike(data[i], data[i + 1], data[i + 2], least)) {paper++; bins[Math.floor(y / h * GRID) * GRID + Math.floor(x / w * GRID)].push(l); sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2];}
  }
  const need = seen / (GRID * GRID) * .25, known = bins.map(b => b.length < need ? 0 : b.sort((a, c) => a - c)[Math.floor(b.length * .8)]);
  // Painted cells take the light of their nearest paper cells.
  const cells = known.map((v, k) => {if (v) return v; let n = 0, t = 0; known.forEach((o, m) => {if (o) {const d = 1 / (1 + ((k % GRID) - (m % GRID)) ** 2 + (Math.floor(k / GRID) - Math.floor(m / GRID)) ** 2) ** 2; n += o * d; t += d;}}); return t ? n / t : 0;});
  const soft = cells.map((_, k) => {const x = k % GRID, y = Math.floor(k / GRID); let n = 0, t = 0; for (let v = Math.max(0, y - 1); v <= Math.min(GRID - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(GRID - 1, x + 1); u++) {n += cells[v * GRID + u]; t++;} return n / t;});
  const sorted = soft.slice().sort((a, b) => a - b);
  return {cells: soft, share: paper / seen, tint: paper ? sum.map(v => v / paper) : null, low: at(.01), high: at(.985), middle: at(.5), top: sorted[Math.floor(sorted.length * .9)], bottom: sorted[Math.floor(sorted.length * .1)]};
}
/**
 * How much of the picture is crayon, paint or coloured pencil, measured against the tint of its own paper, so a sheet
 * under yellow light still counts as white. 0 is a page of writing; a page that is coloured all over gives 1.
 */
export function colouredShare({data, width: w, height: h}) {
  const step = Math.max(1, Math.floor(Math.sqrt(w * h / 40000))), all = [];
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {const i = (y * w + x) * 3; all.push([data[i], data[i + 1], data[i + 2], luma(data, i)]);}
  const middle = list => list.sort((a, b) => a - b)[list.length >> 1], bright = all.map(p => p[3]).sort((a, b) => a - b)[Math.floor((all.length - 1) * .95)];
  const pale = all.filter(p => p[3] >= bright * .72 && p[3] > 1), tint = [0, 1, 2].map(c => middle(pale.map(p => p[c] / p[3])) || 1);
  if (!pale.length || Math.max(...tint) - Math.min(...tint) > .3) return 1;
  return all.filter(p => chroma(p[0] / tint[0], p[1] / tint[1], p[2] / tint[2]) > Math.max(14, p[3] * .11)).length / all.length;
}
/** 0 leave as it is, 1 clear a little. Never suggests the strong setting by itself, and never clears a coloured picture: pale crayon would turn vivid. */
export function clearNeeded(image) {
  if (colouredShare(image) > .06) return 0;
  const l = light(image), uneven = l.share > .45 && l.bottom > 0 && l.top / l.bottom > 1.22;
  return l.high - l.low < 150 || l.low > 78 || uneven || l.share > .45 && l.top < 196 ? 1 : 0;
}
/** Evens out shadow on paper, takes the grey veil off and gives lines more contrast. Colours keep their hue. */
export const clear = (image, level) => atOnce(clearSteps(image, level));
export function* clearSteps(image, level) {
  if (!level) return image;
  const {data, width: w, height: h} = image, l = light(image), out = new Uint8ClampedArray(data.length), strong = level > 1, flatten = l.share > .4 && l.top > 0;
  const white = l.top, even = strong ? 1 : .8, most = strong ? 2.1 : 1.6, tint = [1, 1, 1];
  if (flatten && l.tint) {const mean = (l.tint[0] + l.tint[1] + l.tint[2]) / 3; for (let c = 0; c < 3; c++) tint[c] = clamp(mean / l.tint[c], .86, 1.16) ** (strong ? .9 : .7);}
  const high = flatten ? white : Math.max(l.high, l.low + 40), target = flatten ? strong ? 250 : 244 : 246, lowest = strong ? 8 : 16, lo = Math.min(l.low, high - 60), pull = strong ? 1 : .8, dark = lo > lowest ? lo - (lo - lowest) * (1 - pull) : lo;
  const base = lo > lowest ? lowest : lo, gain = Math.min(strong ? 3.2 : 2.2, (target - base) / Math.max(40, high - dark)), curve = strong ? .32 : .14, table = new Float32Array(1024);
  // A gentle S around the middle: light stays light, pencil gets darker.
  for (let v = 0; v < 1024; v++) {const t = v / 1023; table[v] = 255 * (t + curve * (t - .5) * (1 - (2 * t - 1) ** 2) * (flatten && t > .5 ? .6 : 1));}
  yield;
  for (let y = 0; y < h; y++) {
    if (y % 32 === 31) yield;
    const gy = clamp((y + .5) / h * GRID - .5, 0, GRID - 1), y0 = Math.min(GRID - 2, gy | 0), fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3; let k = 1;
      if (flatten) {
        const gx = clamp((x + .5) / w * GRID - .5, 0, GRID - 1), x0 = Math.min(GRID - 2, gx | 0), fx = gx - x0, c = y0 * GRID + x0;
        const here = (l.cells[c] * (1 - fx) + l.cells[c + 1] * fx) * (1 - fy) + (l.cells[c + GRID] * (1 - fx) + l.cells[c + GRID + 1] * fx) * fy;
        k = clamp(white / Math.max(1, here), .8, most) ** even;
      }
      for (let c = 0; c < 3; c++) out[i + c] = table[clamp(target - (high - data[i + c] * k * tint[c]) * gain, 0, 255) * 4.0117 | 0];
    }
  }
  return {data: out, width: w, height: h};
}
