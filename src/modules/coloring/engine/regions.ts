import {MAP, type Shape} from "./size";

/** 도안 한 장에서 미리 재어 둔 것 */
export type Survey = {
  shape: Shape;
  ids: Uint16Array;
  count: number;
  /** 칸마다 [왼쪽, 위, 오른쪽, 아래] */
  box: Int16Array;
  /** 화소마다 [선이 그어진 가장자리까지의 거리 x 5, 선 없이 트인 가장자리에 가까운 만큼] */
  rim: Uint8Array;
};

/** line은 칸 지도와 같은 크기의 선 그림. 0이 선, 255가 종이 */
export function survey(ids: Uint16Array, line: Uint8Array, shape: Shape): Survey {
  const {w: MAP_W, h: MAP_H} = MAP[shape];
  let count = 0;
  for (const id of ids) if (id > count) count = id;
  const box = new Int16Array((count + 1) * 4);
  for (let i = 0; i <= count; i++) box.set([MAP_W, MAP_H, -1, -1], i * 4);
  for (let y = 0, i = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++, i++) {
      const b = ids[i] * 4;
      if (x < box[b]) box[b] = x;
      if (y < box[b + 1]) box[b + 1] = y;
      if (x > box[b + 2]) box[b + 2] = x;
      if (y > box[b + 3]) box[b + 3] = y;
    }
  }
  return { shape, ids, count, box, rim: edges(ids, line, MAP_W, MAP_H) };
}

/** 도안 한 장의 칸들. 물감이 어디까지 번질 수 있는지 안다. */
export class Regions {
  readonly w: number;
  readonly h: number;
  readonly ids: Uint16Array;
  readonly box: Int16Array;
  readonly count: number;
  readonly rim: Uint8Array;
  /** 칸마다의 넓이(화소) */
  readonly size: Uint32Array;

  private queue: Int32Array;
  /** 마지막으로 번진 물감이 닿은 차례 */
  readonly reach: Uint16Array;

  constructor({ shape, ids, count, box, rim }: Survey) {
    this.w = MAP[shape].w;
    this.h = MAP[shape].h;
    this.queue = new Int32Array(ids.length);
    this.reach = new Uint16Array(ids.length);
    this.ids = ids;
    this.count = count;
    this.box = box;
    this.rim = rim;
    this.size = new Uint32Array(count + 1);
    for (const id of ids) this.size[id] += 1;
  }

  /** 칠한 칸이 도안에서 차지하는 몫. 작은 구멍 하나와 하늘이 같은 한 칸으로 세어지지 않게 넓이로 잰다 */
  share(painted: (id: number) => boolean) {
    let [done, all] = [0, 0];
    for (let id = 1; id <= this.count; id++) {
      all += this.size[id];
      if (painted(id)) done += this.size[id];
    }
    return all ? done / all : 0;
  }

  at(x: number, y: number) {
    if (!(x >= 0 && y >= 0 && x < this.w && y < this.h)) return 0;
    return this.ids[Math.floor(y) * this.w + Math.floor(x)];
  }

  /**
   * (x, y)에 떨어뜨린 물감이 그 칸 안에서 번지는 차례를 reach에 적고, 닿은 자리들과 마지막 차례를 돌려준다.
   * 한 걸음은 네 쪽, 다음 걸음은 여덟 쪽으로 번져 둥글게 퍼진다.
   */
  flow(x: number, y: number) {
    const { ids, queue, reach, box, w: MAP_W, h: MAP_H } = this;
    const start = Math.floor(y) * MAP_W + Math.floor(x);
    const id = ids[start];
    const b = id * 4;
    for (let j = box[b + 1]; j <= box[b + 3]; j++) {
      for (let i = j * MAP_W + box[b]; i <= j * MAP_W + box[b + 2]; i++) if (ids[i] === id) reach[i] = 0xffff;
    }
    let head = 0;
    let tail = 0;
    let step = 0;
    queue[tail++] = start;
    reach[start] = 0;
    while (head < tail) {
      const end = tail;
      step += 1;
      const wide = step % 2 === 0;
      for (; head < end; head++) {
        const at = queue[head];
        const cx = at % MAP_W;
        const l = cx > 0;
        const r = cx < MAP_W - 1;
        const u = at >= MAP_W;
        const d = at < MAP_W * (MAP_H - 1);
        const go = (to: number) => {
          if (ids[to] !== id || reach[to] !== 0xffff) return;
          reach[to] = step;
          queue[tail++] = to;
        };
        if (l) go(at - 1);
        if (r) go(at + 1);
        if (u) go(at - MAP_W);
        if (d) go(at + MAP_W);
        if (wide) {
          if (l && u) go(at - MAP_W - 1);
          if (r && u) go(at - MAP_W + 1);
          if (l && d) go(at + MAP_W - 1);
          if (r && d) go(at + MAP_W + 1);
        }
      }
    }
    return { id, cells: queue.subarray(0, tail), far: step };
  }
}

/** 칸이 바뀌는 자리에서부터의 거리. 물감은 선이 있는 가장자리로만 몰리고, 트인 가장자리에서는 옆 칸과 섞인다. */
function edges(ids: Uint16Array, line: Uint8Array, W: number, MAP_H: number) {
  const drawn = new Uint16Array(ids.length).fill(3000);
  const open = new Uint16Array(ids.length).fill(3000);
  for (let y = 0, i = 0; y < MAP_H; y++) {
    for (let x = 0; x < W; x++, i++) {
      const id = ids[i];
      if (!((x > 0 && ids[i - 1] !== id) || (x < W - 1 && ids[i + 1] !== id) || (y > 0 && ids[i - W] !== id) || (y < MAP_H - 1 && ids[i + W] !== id))) continue;
      let dark = 255;
      for (let v = Math.max(0, y - 2); v <= Math.min(MAP_H - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(W - 1, x + 2); u++) dark = Math.min(dark, line[v * W + u]);
      }
      (dark < 170 ? drawn : open)[i] = 0;
    }
  }
  spread(drawn, W, MAP_H);
  spread(open, W, MAP_H);
  const out = new Uint8Array(ids.length * 2);
  for (let i = 0; i < ids.length; i++) {
    out[i * 2] = Math.min(255, drawn[i]);
    out[i * 2 + 1] = Math.max(0, 255 - open[i] * 7);
  }
  return out;
}

/** 0인 자리에서부터의 거리(x 5)를 앞뒤로 두 번 훑어 채운다 */
function spread(far: Uint16Array, W: number, MAP_H: number) {
  for (let y = 0, i = 0; y < MAP_H; y++) {
    for (let x = 0; x < W; x++, i++) {
      let best = far[i];
      if (x > 0) best = Math.min(best, far[i - 1] + 5);
      if (y > 0) best = Math.min(best, far[i - W] + 5);
      if (x > 0 && y > 0) best = Math.min(best, far[i - W - 1] + 7);
      if (x < W - 1 && y > 0) best = Math.min(best, far[i - W + 1] + 7);
      far[i] = best;
    }
  }
  for (let y = MAP_H - 1, i = far.length - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--, i--) {
      let best = far[i];
      if (x < W - 1) best = Math.min(best, far[i + 1] + 5);
      if (y < MAP_H - 1) best = Math.min(best, far[i + W] + 5);
      if (x < W - 1 && y < MAP_H - 1) best = Math.min(best, far[i + W + 1] + 7);
      if (x > 0 && y < MAP_H - 1) best = Math.min(best, far[i + W - 1] + 7);
      far[i] = best;
    }
  }
}

/** 압축해 둔 칸 지도를 푼다. cut.ts의 mapBytes가 적은 차례의 거꾸로다. */
export async function readMap(file: Blob, shape: Shape) {
  const raw = new Uint8Array(await new Response(file.stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const { w: MAP_W, h: MAP_H } = MAP[shape], n = MAP_W * MAP_H;
  if (raw.length !== n * 2) throw new Error("bad map");
  const ids = new Uint16Array(n);
  for (let i = 0; i < n; i++) ids[i] = (raw[i] | (raw[n + i] << 8)) ^ (i >= MAP_W ? ids[i - MAP_W] : 0);
  return ids;
}
