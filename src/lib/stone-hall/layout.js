// Floor plans of one month: where each 전시실 thumbnail hangs, where feet may go and where a visitor stands to look.
// Metres; -z is ahead of the visitor. `turn` is the wall's rotation about y: a frame faces (sin turn, cos turn).

const EDGE = .72, GAP = .30, DOOR = 2.5;
const facing = turn => [Math.sin(turn), Math.cos(turn)];

/** Two rows from 21 rooms on; fewer rooms hang larger in one row at eye level. */
function frames(count) {
  return count > 20 ? {rows: [2.47, 1.14], w: 1.42, h: 1.20} : {rows: [1.72], w: 1.78, h: 1.50};
}
/** Where a visitor stands for a frame: straight in front, far enough to see both rows. */
function view(x, z, turn, distance) {const [nx, nz] = facing(turn); return {x: x + nx * distance, z: z + nz * distance, yaw: -turn};}

/** 중정: a glass garden in the middle, the month's rooms on the four walls around it. */
export function courtyardLayout(count) {
  const {rows, w, h} = frames(count), pitch = w + GAP, columns = Math.max(1, Math.ceil(count / rows.length));
  let W = 13.6, D = 13.2;
  const fit = length => Math.max(0, Math.floor((length - EDGE * 2 + GAP) / pitch));
  // The way back is in the wall behind the visitor, so that wall is two shorter runs.
  const capacity = () => fit(D) * 2 + fit(W) + fit((W - DOOR) / 2) * 2;
  while (capacity() < columns) {if (W < D * 1.22) W += .2; else D += .2;}
  const side = (W - DOOR) / 2, walls = [
    {x: -W / 2, z: 0, turn: Math.PI / 2, length: D, at: 0}, {x: 0, z: -D / 2, turn: 0, length: W, at: 0}, {x: W / 2, z: 0, turn: -Math.PI / 2, length: D, at: 0},
    {x: 0, z: D / 2, turn: Math.PI, length: side, at: -(DOOR + side) / 2}, {x: 0, z: D / 2, turn: Math.PI, length: side, at: (DOOR + side) / 2},
  ];
  const room = walls.map(wall => fit(wall.length)), used = walls.map(() => 0);
  // Fill the walls a visitor sees first evenly, and the wall behind the visitor last.
  for (let left = columns; left > 0; left--) {
    const open = [0, 1, 2].filter(i => used[i] < room[i]), pick = open.length ? open.reduce((a, b) => used[b] / room[b] < used[a] / room[a] ? b : a) : used[3] < room[3] && used[3] <= used[4] ? 3 : 4;
    used[pick]++;
  }
  const slots = [];
  walls.forEach((wall, i) => {
    const cos = Math.cos(wall.turn), sin = Math.sin(wall.turn);
    for (let c = 0; c < used[i]; c++) {
      const along = wall.at + (c - (used[i] - 1) / 2) * pitch, x = wall.x + cos * along, z = wall.z - sin * along;
      for (const y of rows) if (slots.length < count) slots.push({x, z, y, w, h, turn: wall.turn, wall: i, stand: view(x, z, wall.turn, rows.length > 1 ? 2.35 : 2.25)});
    }
  });
  const walk = 3.3, front = 5.7, gw = W - walk * 2, gd = D - walk - front, gz = (walk - front) / 2, m = walk / 2;
  const stone = {x: -gw / 2 + .7, z: gz + gd / 2 + .42, w: 1.36, d: .34, turn: 0};
  return {
    kind: 'courtyard', W, D, height: 3.5, door: DOOR, walls, slots, garden: {w: gw, d: gd, z: gz},
    solids: [{x: 0, z: gz, w: gw + .2, d: gd + .2, turn: 0}, stone], stone, bounds: [-W / 2 + .35, W / 2 - .35, -D / 2 + .35, D / 2 - .35],
    corners: [[-W / 2 + m, -D / 2 + m], [W / 2 - m, -D / 2 + m], [W / 2 - m, D / 2 - 2.6], [-W / 2 + m, D / 2 - 2.6]],
    spawn: {x: 0, z: D / 2 - .55, yaw: 0}, exit: {x: 0, z: D / 2, turn: Math.PI},
  };
}

/** 회랑: plaster fins turned towards the visitor on both sides, the sea at the far end. */
export function corridorLayout(count) {
  const per = count <= 8 ? 1 : count <= 18 ? 2 : 4, cols = per === 1 ? 1 : 2;
  const {w, h} = per === 1 ? {w: 2.05, h: 1.72} : per === 2 ? {w: 1.40, h: 1.24} : {w: 1.36, h: 1.16};
  const rows = per === 4 ? [2.42, 1.15] : [1.70], panels = Math.max(2, Math.ceil(count / per)), pairs = Math.ceil(panels / 2);
  const W = 10.4, theta = .50, finW = 3.08, step = 3.9, L = 6.7 + pairs * step + 3.4, start = L / 2, cx = 3.02;
  const fins = [], slots = [];
  for (let i = 0; i < panels; i++) {
    const left = i % 2 === 0, turn = left ? theta : -theta, x = left ? -cx : cx, z = start - 7.7 - Math.floor(i / 2) * step;
    fins.push({x, z, turn, w: finW, d: .22});
    const cos = Math.cos(turn), sin = Math.sin(turn), [nx, nz] = facing(turn);
    for (const y of rows) for (let c = 0; c < cols && slots.length < Math.min(count, (i + 1) * per); c++) {
      const along = cols === 1 ? 0 : (c - .5) * (w + .10), px = x + cos * along + nx * .115, pz = z - sin * along + nz * .115;
      slots.push({x: px, z: pz, y, w, h, turn, wall: i, stand: view(x + cos * along * .55, z - sin * along * .55, turn, 2.45)});
    }
  }
  return {
    kind: 'corridor', W, D: L, height: 3.5, fins, slots, solids: fins.map(fin => ({...fin, w: fin.w + .1, d: fin.d + .1})).concat([{x: 0, z: -L / 2 + 2.1, w: 2.1, d: .6, turn: 0}]),
    bounds: [-W / 2 + .5, W / 2 - .5, -L / 2 + .6, L / 2 - .35], corners: Array.from({length: pairs + 2}, (_, i) => [0, start - 4.5 - i * step]).filter(([, z]) => z > -L / 2 + 2.7),
    spawn: {x: 0, z: start - .5, yaw: 0}, exit: {x: 0, z: start, turn: Math.PI},
  };
}

export const FOOT = .24;
/** May a visitor stand here? */
export function clear(plan, x, z, margin = FOOT) {
  const [x0, x1, z0, z1] = plan.bounds;
  if (x < x0 || x > x1 || z < z0 || z > z1) return false;
  return !plan.solids.some(solid => {
    const dx = x - solid.x, dz = z - solid.z, cos = Math.cos(solid.turn), sin = Math.sin(solid.turn);
    const ox = Math.max(Math.abs(cos * dx - sin * dz) - solid.w / 2, 0), oz = Math.max(Math.abs(sin * dx + cos * dz) - solid.d / 2, 0);
    return ox * ox + oz * oz < margin * margin;
  });
}
const open = (plan, a, b) => {const far = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(far / .12)); for (let i = 0; i <= n; i++) if (!clear(plan, a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false; return true;};

/** Shortest walk between two points round the garden or the fins; null when there is none. */
export function route(plan, from, to) {
  if (open(plan, from, to)) return [to];
  const nodes = [from, ...plan.corners, to], goal = nodes.length - 1, cost = nodes.map((_, i) => i ? Infinity : 0), back = nodes.map(() => -1), done = new Set();
  while (done.size < nodes.length) {
    let at = -1;
    nodes.forEach((_, i) => {if (!done.has(i) && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;});
    if (at < 0) return null;
    if (at === goal) break;
    done.add(at);
    nodes.forEach((node, i) => {
      const next = cost[at] + Math.hypot(node[0] - nodes[at][0], node[1] - nodes[at][1]);
      if (!done.has(i) && next < cost[i] && open(plan, nodes[at], node)) {cost[i] = next; back[i] = at;}
    });
  }
  if (back[goal] < 0) return null;
  const path = [];
  for (let i = goal; i > 0; i = back[i]) path.unshift(nodes[i]);
  return path;
}
