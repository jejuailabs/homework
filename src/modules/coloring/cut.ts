/**
 * 선 그림을 칠할 수 있는 칸으로 나눈다. 화소 계산뿐이라 어디서든 돌고, 그림 파일을 열고 적는 일은 server.ts가 맡는다.
 * 제주포토 컬러링북의 tools/color_assets.py와 같은 방법이다: 큰 공부터 굴려 보아 좁은 틈을 막힌 것으로 여기므로, 선이 조금 벌어져 있어도 물감이 새지 않는다.
 * `paper`는 0이 선, 1이 종이. 길이의 단위는 긴 변 1536 화소의 선 그림이다.
 */
export type Cut = {
  /** 이보다 작은 칸(화소)은 손끝으로 누를 수 없어 이웃 칸에 붙인다 */
  small?: number;
  /** 한 칸에 폭 싸인 구멍이 이보다 작으면 그 칸과 함께 칠해진다 */
  hole?: number;
};
/** 둘레의 선에서 떨어져 혼자 있는 이보다 짧은 획은 무늬와 풀잎이다. 칸을 나누지 않는다. */
const STROKE = 90;
/** 맞닿은 데의 이만큼이 트여 있으면 한 칸으로 본다 */
const OPEN = 0.52;
const INK = 0.72;
const BALLS = [10, 6.5, 4.2, 2.8, 1.8, 1.1];

/** 계산이 길다. 같은 서버가 받은 다른 요청이 멈추지 않도록 단계 사이마다 자리를 비켜 준다. */
export const breathe = () => new Promise<void>(done => setTimeout(done));

/** 밝기(0~255)를 종이와 선으로. 종이의 얼룩은 지우고 선의 가장자리는 부드럽게 남긴다. */
export function toPaper(grey: Uint8Array | Uint8ClampedArray): Float32Array {
  const scale = Float32Array.from({length: 256}, (_, v) => Math.min(1, Math.max(0, (v / 255 - 0.26) / (0.84 - 0.26)))), out = new Float32Array(grey.length);
  for (let i = 0; i < grey.length; i++) out[i] = scale[grey[i]];
  return out;
}

/** 이어진 덩어리마다 번호(1부터)를 매긴다. */
function components(on: Uint8Array, w: number, h: number, eight: boolean) {
  const label = new Int32Array(on.length), queue = new Int32Array(on.length), size = [0], box: [number, number, number, number][] = [[0, 0, 0, 0]];
  let count = 0;
  for (let start = 0; start < on.length; start++) {
    if (!on[start] || label[start]) continue;
    count += 1;
    let head = 0, tail = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    queue[tail++] = start; label[start] = count;
    while (head < tail) {
      const at = queue[head++], x = at % w, y = (at - x) / w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const v = y + dy; if (v < 0 || v >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy || !eight && dx && dy) continue;
          const u = x + dx; if (u < 0 || u >= w) continue;
          const to = v * w + u;
          if (on[to] && !label[to]) {label[to] = count; queue[tail++] = to;}
        }
      }
    }
    size.push(tail); box.push([x0, y0, x1, y1]);
  }
  return {label, count, size, box};
}

/** 화소마다 가장 가까운 `on` 화소와 거기까지의 거리 제곱(정확한 유클리드 거리). */
export function nearest(on: (i: number) => boolean, w: number, h: number) {
  const from = new Int32Array(w * h).fill(-1), dist = new Float64Array(w * h), rows = new Int32Array(w * h).fill(-1), FAR = 1e12;
  for (let x = 0; x < w; x++) {
    let last = -1;
    for (let y = 0; y < h; y++) {const i = y * w + x; if (on(i)) last = y; rows[i] = last;}
    last = -1;
    for (let y = h - 1; y >= 0; y--) {const i = y * w + x; if (on(i)) last = y; if (last >= 0 && (rows[i] < 0 || last - y < y - rows[i])) rows[i] = last;}
  }
  const hull = new Int32Array(w), edge = new Float64Array(w + 1), f = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {const row = rows[y * w + x]; f[x] = row < 0 ? FAR : (y - row) ** 2;}
    let k = -1;
    for (let q = 0; q < w; q++) {
      if (f[q] >= FAR) continue;
      let s = -Infinity;
      while (k >= 0) {
        const p = hull[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p));
        if (s > edge[k]) break;
        k -= 1; s = -Infinity;
      }
      k += 1; hull[k] = q; edge[k] = k ? s : -Infinity; edge[k + 1] = Infinity;
    }
    if (k < 0) {for (let x = 0; x < w; x++) dist[y * w + x] = FAR; continue;}
    for (let x = 0, n = 0; x < w; x++) {
      while (edge[n + 1] < x) n += 1;
      const p = hull[n]; dist[y * w + x] = (x - p) ** 2 + f[p]; from[y * w + x] = rows[y * w + p] * w + p;
    }
  }
  return {from, dist};
}
/** 빈 데를 가장 가까운 칸으로 채운다. `where`가 없으면 선 밑까지 모두 채운다. */
function spread(label: Int32Array, w: number, h: number, where?: Uint8Array) {
  const {from} = nearest(i => label[i] > 0, w, h), out = label.slice();
  for (let i = 0; i < out.length; i++) if (!label[i] && from[i] >= 0 && (!where || where[i])) out[i] = label[from[i]];
  return out;
}
/** 맞닿은 두 칸과 맞닿은 길이. `free`가 있으면 둘 다 빈 자리인 데만 잰다. */
function touching(label: Int32Array, w: number, h: number, n: number, free?: Uint8Array) {
  const met = new Map<number, number>();
  const meet = (i: number, j: number) => {
    const a = label[i], b = label[j];
    if (a === b || !a || !b || free && !(free[i] && free[j])) return;
    const key = a < b ? a * n + b : b * n + a; met.set(key, (met.get(key) ?? 0) + 1);
  };
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {if (x) meet(i, i - 1); if (y) meet(i, i - w);}
  return [...met].map(([key, c]): [number, number, number] => [Math.floor(key / n), key % n, c]);
}
const rootOf = (to: Int32Array, i: number) => {while (to[i] !== i) {to[i] = to[to[i]]; i = to[i];} return i;};
const identity = (n: number) => Int32Array.from({length: n}, (_, i) => i);
function areas(label: Int32Array, n: number, free: Uint8Array) {
  const area = new Int32Array(n), there = new Uint8Array(n);
  for (let i = 0; i < label.length; i++) {there[label[i]] = 1; if (free[i]) area[label[i]] += 1;}
  return {area, there};
}

/** 선 그림 한 장의 칸 번호(1부터, 위에서 아래로). 선 밑까지 이웃 칸이 번져 있어 이음매가 선에 가려진다. */
export async function cutRegions(paper: Float32Array, w: number, h: number, {small = 95, hole = 700}: Cut = {}): Promise<Int32Array> {
  const ink = new Uint8Array(paper.length);
  for (let i = 0; i < ink.length; i++) ink[i] = paper[i] < INK ? 1 : 0;
  const pen = components(ink, w, h, true), lone = pen.box.map(([x0, y0, x1, y1], i) => i > 0 && Math.max(x1 - x0, y1 - y0) + 1 < STROKE), free = new Uint8Array(ink.length);
  for (let i = 0; i < ink.length; i++) free[i] = !ink[i] || lone[pen.label[i]] ? 1 : 0;
  await breathe();
  const far = nearest(i => !free[i], w, h).dist;
  for (let i = 0; i < far.length; i++) far[i] = Math.sqrt(far[i]);

  let label: Int32Array = new Int32Array(free.length), count = 0;
  const mark = new Int32Array(free.length); let turn = 0;
  for (const ball of BALLS) {
    await breathe();
    const open = new Uint8Array(free.length);
    for (let i = 0; i < open.length; i++) open[i] = far[i] > ball && !label[i] ? 1 : 0;
    const core = components(open, w, h, false), renumber = core.size.map((size, i) => i && size >= 8 ? ++count : 0);
    for (let i = 0; i < open.length; i++) if (core.label[i] && !label[i]) label[i] = renumber[core.label[i]];
    // 공이 닿은 데서 공의 반지름만큼만 되돌아 넓힌다
    let front: number[] = [];
    for (let i = 0; i < label.length; i++) if (label[i]) {const x = i % w; if (x && !label[i - 1] || x < w - 1 && !label[i + 1] || i >= w && !label[i - w] || i < label.length - w && !label[i + w]) front.push(i);}
    for (let step = Math.ceil(ball) + 1; step > 0 && front.length; step--) {
      const next: number[] = [], value: number[] = []; turn += 1;
      const reach = (to: number) => {
        if (label[to] || !free[to] || mark[to] === turn) return;
        mark[to] = turn; const x = to % w;
        next.push(to); value.push(Math.max(x ? label[to - 1] : 0, x < w - 1 ? label[to + 1] : 0, to >= w ? label[to - w] : 0, to < label.length - w ? label[to + w] : 0));
      };
      for (const at of front) {const x = at % w; if (x) reach(at - 1); if (x < w - 1) reach(at + 1); if (at >= w) reach(at - w); if (at < label.length - w) reach(at + w);}
      for (let i = 0; i < next.length; i++) label[next[i]] = value[i];
      front = next;
    }
  }
  if (!count) return new Int32Array(free.length).fill(1);
  await breathe();
  label = spread(label, w, h, free);
  return tidy(await merge(label, w, h, count + 1, free, far, small, hole));
}

/** 선 없이 제 굵기만큼 넓게 맞닿은 칸은 본디 한 칸이다. 너무 작은 칸은 가장 길게 맞닿은 이웃에 붙인다. */
async function merge(label: Int32Array, w: number, h: number, n: number, free: Uint8Array, far: Float64Array, small: number, hole: number) {
  const root = identity(n), thick = new Float64Array(n);
  for (let i = 0; i < label.length; i++) if (2 * far[i] > thick[label[i]]) thick[label[i]] = 2 * far[i];
  // 두 칸 사이에 그은 선보다 트인 데가 더 길면 본디 한 칸이다. 끊어 그은 지평선은 트인 데가 많아도 선이 더 길다.
  const shared = new Map(touching(spread(label, w, h), w, h, n).map(([i, j, c]) => [i * n + j, c]));
  const links = touching(label, w, h, n, free).map(([i, j, c]) => ({open: c / Math.max(c, shared.get(i * n + j) ?? c), c, i, j})).sort((a, b) => b.open - a.open || b.c - a.c || b.i - a.i || b.j - a.j);
  for (const {open, c, i: a, j: b} of links) {
    const i = rootOf(root, a), j = rootOf(root, b);
    if (i !== j && (open > 0.62 || open > OPEN && c > 0.3 * Math.min(thick[i], thick[j]))) {root[j] = i; thick[i] = Math.max(thick[i], thick[j]);}
  }
  for (let i = 0; i < label.length; i++) label[i] = rootOf(root, label[i]);
  await breathe();
  label = holes(label, w, h, n, free, hole);
  await breathe();
  // 선 밑까지 번지게 한 뒤에 작은 칸을 붙인다
  label = spread(label, w, h);
  for (let round = 0; round < 4; round++) {
    await breathe();
    const {area, there} = areas(label, n, free), tiny = (i: number) => i > 0 && there[i] === 1 && area[i] < small, best = new Map<number, [number, number]>();
    for (const [i, j, c] of touching(label, w, h, n)) for (const [me, other] of [[i, j], [j, i]]) if (tiny(me) && c > (best.get(me)?.[0] ?? 0)) best.set(me, [c, other]);
    if (!best.size) break;
    const swap = identity(n);
    for (const [me, [, to]] of best) if (!tiny(to) || area[to] > area[me] || area[to] === area[me] && to > me) swap[me] = to;
    for (let i = 0; i < label.length; i++) label[i] = swap[label[i]];
  }
  return label;
}
/** 돌에 난 구멍처럼 한 칸에 폭 싸인 작은 칸은 그 칸에 붙인다. 큰 구멍은 따로 칠할 수 있게 남긴다. */
function holes(label: Int32Array, w: number, h: number, n: number, free: Uint8Array, hole: number) {
  const whole = spread(label, w, h), {area} = areas(label, n, free), around = new Map<number, [number, number][]>(), to = identity(n);
  const put = (a: number, b: number, c: number) => {const list = around.get(a); if (list) list.push([b, c]); else around.set(a, [[b, c]]);};
  for (const [i, j, c] of touching(whole, w, h, n)) {put(i, j, c); put(j, i, c);}
  for (const me of [...around.keys()].sort((a, b) => area[a] - area[b] || a - b)) {
    if (area[me] > hole) break;
    const near = new Map<number, number>(), self = rootOf(to, me); let sum = 0, host = 0;
    for (const [other, c] of around.get(me)!) {const root = rootOf(to, other); if (root !== self) {near.set(root, (near.get(root) ?? 0) + c); sum += c;}}
    for (const [root, c] of near) if (!host || c > near.get(host)!) host = root;
    if (host && near.get(host)! > 0.8 * sum && area[host] > 4 * area[me]) to[self] = host;
  }
  for (let i = 0; i < label.length; i++) label[i] = rootOf(to, label[i]);
  return label;
}
/** 위에서 아래로 1부터 다시 번호를 매긴다 */
export function tidy(label: Int32Array) {
  const names = new Map<number, number>(), out = new Int32Array(label.length);
  for (let i = 0; i < label.length; i++) {let id = names.get(label[i]); if (!id) {id = names.size + 1; names.set(label[i], id);} out[i] = id;}
  return out;
}

/** 칸 번호를 칸 지도의 크기로 옮긴다. 16비트에 담기지 않을 만큼 많은 칸은 도안이 아니다. */
export function toMap(label: Int32Array, from: {w: number; h: number}, to: {w: number; h: number}) {
  const big = new Int32Array(to.w * to.h);
  for (let y = 0, o = 0; y < to.h; y++) {const row = Math.floor(y * from.h / to.h) * from.w; for (let x = 0; x < to.w; x++, o++) big[o] = label[row + Math.floor(x * from.w / to.w)];}
  const ids = tidy(big); let count = 0;
  for (const id of ids) if (id > count) count = id;
  if (count > 60_000) throw new Error('too many cells');
  return {ids: Uint16Array.from(ids), count};
}
/** 윗줄과 다른 데만 남긴 뒤 낮은 자리와 높은 자리를 나눈다. 이대로 압축하면 작아진다. engine/regions.ts의 readMap이 거꾸로 푼다. */
export function mapBytes(ids: Uint16Array, w: number) {
  const out = new Uint8Array(ids.length * 2);
  for (let i = 0; i < ids.length; i++) {const code = ids[i] ^ (i >= w ? ids[i - w] : 0); out[i] = code & 255; out[ids.length + i] = code >> 8;}
  return out;
}
