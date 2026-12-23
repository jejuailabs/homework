// Builds one month as a walkable scene. Light is painted (pools, sun patches, soft shadows), so nothing is computed per frame.
import {raisedLetters} from './letters.js';
import {createParts} from '../stone-exhibition/parts.js';

const SERIF = '"Nanum Myeongjo","Noto Serif KR","AppleMyungjo","Batang",serif', SANS = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
export const HALL_IMAGES = {courtyard: ['frame', 'window', 'lightpool', 'plaster', 'slab', 'oak', 'door', 'ceiling', 'pier', 'moss', 'dapple', 'maple', 'silver', 'lowwall', 'namestone', 'sky', 'bench'], corridor: ['frame', 'window', 'lightpool', 'plaster', 'slab', 'oak', 'door', 'ceiling', 'stonewall', 'sea', 'bench']};

/** Different murals in one month. */
export const MURAL_PARTS = 3;

function canvas(w, h, draw) {const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d', {willReadFrequently: true}), w, h); return c;}

const softCanvas = () => canvas(128, 128, (p, w, h) => {p.filter = 'blur(9px)'; p.fillStyle = '#000'; p.fillRect(20, 20, w - 40, h - 40);});
const glowCanvas = (from, to) => canvas(8, 128, (p, w, h) => {const g = p.createLinearGradient(0, h, 0, 0); g.addColorStop(0, from); g.addColorStop(1, to); p.fillStyle = g; p.fillRect(0, 0, w, h);});

/** All labels in one picture: the 전시실 title, its class, date and number of works, and a mark when homework made it. */
function captionAtlas(T, rooms, anisotropy) {
  const cols = 4, cw = 512, ch = 112, rows = Math.max(1, Math.ceil(rooms.length / cols));
  const sheet = canvas(cols * cw, rows * ch, p => {
    p.textBaseline = 'middle';
    rooms.forEach((room, i) => {
      const x = i % cols * cw + 6, y = Math.floor(i / cols) * ch, wide = cw - 12;
      const cut = (text, max) => {let out = text; while (out.length > 1 && p.measureText(out === text ? out : `${out}…`).width > max) out = out.slice(0, -1); return out === text ? out : `${out}…`;};
      p.font = `800 46px ${SERIF}`; p.fillStyle = '#2f281f'; p.fillText(cut(room.title, wide), x, y + 34);
      p.font = `600 29px ${SANS}`;
      let left = x;
      {const mark = room.source === 'homework' ? '숙제' : '직접', w = p.measureText(mark).width + 22; p.fillStyle = room.source === 'homework' ? '#5f7350' : '#a8623d'; p.beginPath(); p.roundRect(x, y + 66, w, 38, 8); p.fill(); p.fillStyle = '#fff'; p.fillText(mark, x + 11, y + 86); left += w + 12;}
      p.fillStyle = '#75695a'; p.fillText(cut(room.meta, wide - (left - x)), left, y + 86);
    });
  });
  const map = new T.CanvasTexture(sheet); map.colorSpace = T.SRGBColorSpace; map.anisotropy = anisotropy;
  return {map, uv: i => {const u = i % cols / cols, v = 1 - (Math.floor(i / cols) + 1) / rows; return [u, v, u + 1 / cols, v + 1 / rows];}, aspect: cw / ch};
}

// Where the photographed frame ends and its mat begins, in parts of that photograph; and its real size.
const FRAME = {u: 175 / 2227, v: 175 / 1872, metre: .044 / 59}, WINDOW = {part: 1 / 3, metre: .0011};
/** Nine-slice rectangles in one geometry: corners keep their shape, only the straight runs stretch. */
function sliced(T, count, {u, v, hollow}) {
  const cells = hollow ? [0, 1, 2, 3, 5, 6, 7, 8] : [0, 1, 2, 3, 4, 5, 6, 7, 8], position = new Float32Array(count * 48), uv = new Float32Array(count * 32), index = [];
  for (let n = 0; n < count; n++) {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {const at = n * 16 + j * 4 + i; uv[at * 2] = [0, u, 1 - u, 1][i]; uv[at * 2 + 1] = [0, v, 1 - v, 1][j];}
    for (const cell of cells) {const a = n * 16 + Math.floor(cell / 3) * 4 + cell % 3; index.push(a, a + 1, a + 5, a, a + 5, a + 4);}
  }
  const geometry = new T.BufferGeometry(); geometry.setAttribute('position', new T.BufferAttribute(position, 3)); geometry.setAttribute('uv', new T.BufferAttribute(uv, 2)); geometry.setIndex(index);
  return {geometry, put(n, slot, by, w, h, dy, bandX, bandY = bandX) {
    const sin = Math.sin(slot.turn), cos = Math.cos(slot.turn), xs = [-w / 2, -w / 2 + bandX, w / 2 - bandX, w / 2], ys = [-h / 2, -h / 2 + bandY, h / 2 - bandY, h / 2];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {const at = (n * 16 + j * 4 + i) * 3; position[at] = slot.x + sin * by + cos * xs[i]; position[at + 1] = slot.y + dy + ys[j]; position[at + 2] = slot.z + cos * by - sin * xs[i];}
    geometry.attributes.position.needsUpdate = true;
  }};
}

export function buildHall({T, plan, rooms, images, title, anisotropy, high}) {
  const root = new T.Group(), solid = new T.Group(), shine = new T.Group(), pictures = [], blockers = [];
  root.add(solid, shine);
  const quad = new T.PlaneGeometry(), cube = new T.BoxGeometry(), post = new T.BoxGeometry(), place = new T.Object3D(), H = plan.height;
  // Solid things keep the light of the room on their sides: fronts bright, flanks and undersides darker. Grain runs up a post.
  quad.setAttribute('color', new T.Float32BufferAttribute(new Array(12).fill(1), 3));
  for (const box of [cube, post]) box.setAttribute('color', new T.Float32BufferAttribute([.80, .72, 1, .60, .97, .90].flatMap(light => new Array(12).fill(light)), 3));
  {const uv = post.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));}
  // Every wall of one photograph shares one upload: less memory, and no wall can miss what another shows.
  const maps = new Map(), photos = new Map();
  const texture = (key, x = 1, y = 1) => {
    const id = `${key}|${x}|${y}`;
    if (!maps.has(id)) {const map = photos.get(key)?.clone() ?? new T.Texture(images[key]); photos.has(key) || photos.set(key, map); map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(x, y); map.anisotropy = anisotropy; map.needsUpdate = true; maps.set(id, map);}
    return maps.get(id);
  };
  const flat = (key, x, y, color = '#ffffff', more = {}) => new T.MeshBasicMaterial({map: texture(key, x, y), color, vertexColors: true, ...more});
  const painted = (source, more = {}) => {const map = new T.CanvasTexture(source); map.colorSpace = T.SRGBColorSpace; return new T.MeshBasicMaterial({map, transparent: true, depthWrite: false, ...more});};
  const add = (parent, geometry, material, x, y, z, w, h, d = 1, turn = 0, tip = 0) => {
    const mesh = new T.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.scale.set(w, h, d); mesh.rotation.set(tip, turn, 0, 'YXZ'); parent.add(mesh); return mesh;
  };
  const many = (parent, geometry, material, items, order = 0) => {
    if (!items.length) return null;
    const mesh = new T.InstancedMesh(geometry, material, items.length);
    items.forEach(([x, y, z, w, h, d, turn, tip = 0], i) => {place.position.set(x, y, z); place.scale.set(w, h, d); place.rotation.set(tip, turn, 0, 'YXZ'); place.updateMatrix(); mesh.setMatrixAt(i, place.matrix);});
    mesh.renderOrder = order; mesh.computeBoundingSphere(); parent.add(mesh); return mesh;
  };
  const ahead = (slot, by, along = 0) => [slot.x + Math.sin(slot.turn) * by + Math.cos(slot.turn) * along, slot.z + Math.cos(slot.turn) * by - Math.sin(slot.turn) * along];
  const plaster = '#e6d6c0', additive = {blending: T.AdditiveBlending};
  const beam = new T.Texture(images.lightpool); beam.needsUpdate = true;
  const pool = new T.MeshBasicMaterial({alphaMap: beam, color: '#fff4db', transparent: true, depthWrite: false}), soft = painted(softCanvas(), {opacity: .40}), footShade = painted(glowCanvas('rgba(52,38,24,.42)', 'rgba(52,38,24,0)'));
  const oak = flat('oak', 1.4, .10, '#e9cda4'), darkOak = flat('oak', 2.4, .10, '#dcbc90'), metal = painted(canvas(64, 8, (p, w, h) => {const g = p.createLinearGradient(0, 0, w, 0); for (const [at, tone] of [[0, '#5f564b'], [.2, '#b7ab9a'], [.32, '#efe6d6'], [.5, '#a09484'], [.8, '#544c42'], [1, '#5f564b']]) g.addColorStop(at, tone); p.fillStyle = g; p.fillRect(0, 0, w, h);}), {transparent: false, depthWrite: true}), lens = new T.MeshBasicMaterial({color: '#fff3d6'});

  // Polished basalt slabs; on a computer the hall is mirrored in them.
  const floor = add(root, quad, flat('slab', plan.W / 2.7, plan.D / 2.7, plan.kind === 'corridor' ? '#bdb5ab' : '#c2bdb6', {transparent: high, opacity: high ? (plan.kind === 'corridor' ? .84 : .88) : 1}), 0, 0, 0, plan.W, plan.D, 1, 0, -Math.PI / 2);
  floor.renderOrder = 1;

  const spots = [], murals = []; let cuts = null;
  // One pool of light over every column of frames.
  const columns = new Map();
  plan.slots.forEach(slot => {const key = `${slot.x.toFixed(2)},${slot.z.toFixed(2)}`; if (!columns.has(key)) columns.set(key, slot);});

  if (plan.kind === 'courtyard') courtyard(); else corridor();
  hang();

  function courtyard() {
    const {W, D, garden} = plan, gw = garden.w, gd = garden.d, gz = garden.z, north = gz - gd / 2, south = gz + gd / 2;
    for (const [x, z, turn, w] of [[-W / 2, 0, Math.PI / 2, D], [0, -D / 2, 0, W], [W / 2, 0, -Math.PI / 2, D], [0, D / 2, Math.PI, W]]) {
      add(solid, quad, flat('plaster', w / 2.4, H / 2.4, plaster), x, H / 2, z, w, H, 1, turn);
      const [fx, fz] = [x + Math.sin(turn) * .012, z + Math.cos(turn) * .012];
      add(solid, quad, footShade, fx, .45, fz, w, .9, 1, turn);
      add(solid, cube, darkOak, x + Math.sin(turn) * .05, H - .07, z + Math.cos(turn) * .05, w, .14, .10, turn);
    }
    // Basalt piers fold round the four corners, two photographs of stacked boulders meeting at the arris.
    const pier = flat('pier', .30, 1, '#f2ede6'), span = .70;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {add(solid, cube, pier, sx * (W / 2 - span / 2), H / 2, sz * (D / 2 - .16), span, H, .32); add(solid, cube, pier, sx * (W / 2 - .15), H / 2, sz * (D / 2 - span / 2), .30, H, span);}
    // Slatted ceiling round the open sky, with beams.
    const rx = (W - gw) / 2, tint = '#f6dfbc', depth = s => s < 0 ? north + D / 2 : D / 2 - south, edge = s => s < 0 ? north : south;
    for (const s of [-1, 1]) {
      add(solid, quad, flat('ceiling', W / 1.7, depth(s) / 1.7, tint), 0, H, edge(s) + s * depth(s) / 2, W, depth(s), 1, 0, Math.PI / 2);
      add(solid, quad, flat('ceiling', rx / 1.7, gd / 1.7, tint), s * (gw / 2 + rx / 2), H, gz, rx, gd, 1, 0, Math.PI / 2);
    }
    const beams = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {const dx = rx, dz = depth(sz), far = Math.hypot(dx, dz); beams.push([sx * (gw / 2 + dx / 2), H - .10, edge(sz) + sz * dz / 2, far, .20, .14, Math.atan2(-sz * dz, sx * dx)]);}
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) beams.push([sx * gw / 3, H - .08, edge(sz) + sz * depth(sz) / 2, depth(sz), .16, .12, Math.PI / 2]);
    many(solid, cube, darkOak, beams);
    // Oak frame of the glass garden.
    const posts = [], rails = [], seams = [], y = H / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) posts.push([sx * gw / 2, y, edge(sz), .15, H, .15, 0]);
    const across = Math.max(3, Math.round(gw / 6) * 2 + 1), deep = Math.max(1, Math.round(gd / 2.2));
    for (const s of [-1, 1]) {
      rails.push([0, H - .14, edge(s), gw, .28, .13, 0], [0, .06, edge(s), gw, .12, .16, 0], [s * gw / 2, H - .14, gz, gd, .28, .13, Math.PI / 2], [s * gw / 2, .06, gz, gd, .12, .16, Math.PI / 2]);
      for (let i = 1; i < across; i++) seams.push([-gw / 2 + gw * i / across, y, edge(s), .014, H, .03, 0]);
      for (let i = 1; i < deep; i++) posts.push([s * gw / 2, y, north + gd * i / deep, .06, H, .035, 0]);
    }
    many(solid, post, oak, posts); many(solid, cube, oak, rails);
    many(solid, cube, new T.MeshBasicMaterial({color: '#4d463d'}), seams);
    // The light well above the garden and the sky over it.
    const well = flat('oak', 2, .3, '#ecd9bd');
    for (const s of [-1, 1]) {add(solid, quad, well, 0, H + .45, edge(s), gw, .9, 1, s > 0 ? Math.PI : 0); add(solid, quad, well, s * gw / 2, H + .45, gz, gd, .9, 1, -s * Math.PI / 2);}
    add(root, quad, new T.MeshBasicMaterial({map: texture('sky')}), 0, H + 3.2, gz - gd * .9, gw * 2.1, gd * 4, 1, 0, Math.PI / 2);
    // Garden: moss gravel, a sunlit dry wall, drifts of silver grass, one maple.
    add(root, quad, flat('moss', gw / 2.2, gd / 2.2), 0, .035, gz, gw - .1, gd - .1, 1, 0, -Math.PI / 2);
    const leaf = (key, color = '#ffffff') => new T.MeshBasicMaterial({map: texture(key), color, alphaTest: .34, side: T.DoubleSide, alphaToCoverage: true}), ratio = key => images[key].width / images[key].height, drifts = [];
    let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const drift = (x, z, h, turn) => {const w = h * ratio('silver') * (random() < .5 ? -1 : 1); drifts.push([x * gw, h / 2 - .02, gz + z * gd, w, h, 1, turn]);};
    for (const [x, z, h, turn] of [[-.22, -.34, 1.25, .06], [.20, -.38, 1.10, -.08], [-.26, -.16, 1.35, -.10], [.05, -.20, 1.22, .14], [-.30, .03, 1.20, .12], [-.06, .06, 1.12, -.06], [.24, -.02, 1.02, .10], [-.32, .20, .86, -.10]]) drift(x, z, h, turn);
    for (const [x, z, h] of [[-.40, -.20, .95], [-.24, -.16, 1.0], [-.06, -.20, 1.0], [.12, -.18, .95], [.36, -.20, .9]]) drift(x, z, h, Math.PI / 2 + random() * .3 - .15);
    many(root, quad, leaf('silver'), drifts);
    // The wall is a photograph on both faces over a stone core, so it holds from every side.
    const wallW = gw * .50, wallH = wallW / ratio('lowwall'), wx = gw * .17, wz = gz + gd * .27;
    add(root, cube, flat('pier', .5, .16, '#d8d2ca'), wx, wallH * .38, wz, wallW * .95, wallH * .76, .38);
    for (const s of [-1, 1]) add(root, quad, leaf('lowwall'), wx, wallH / 2 - .01, wz + s * .20, wallW, wallH, 1, s < 0 ? Math.PI : 0);
    add(root, quad, soft, wx, .05, wz, wallW * 1.25, 1.1, 1, 0, -Math.PI / 2);
    const size = 3.7, tree = add(root, quad, leaf('maple'), gw * .20, size / 2 - .02, gz - gd * .10, size * ratio('maple'), size);
    const face = mesh => {mesh.onBeforeRender = (_r, _s, camera) => {mesh.rotation.y = Math.atan2(camera.position.x - mesh.position.x, camera.position.z - mesh.position.z); mesh.updateMatrixWorld();};}; face(tree);
    add(root, quad, soft, tree.position.x, .05, tree.position.z, 2.2, 1.5, 1, 0, -Math.PI / 2);
    // Glass catches a little sky.
    const glass = painted(canvas(128, 128, (p, w, h) => {const g = p.createLinearGradient(0, 0, w, h); g.addColorStop(0, 'rgba(225,240,245,.20)'); g.addColorStop(.35, 'rgba(225,240,245,.03)'); g.addColorStop(.52, 'rgba(255,250,235,.13)'); g.addColorStop(.6, 'rgba(255,250,235,.02)'); g.addColorStop(1, 'rgba(215,232,236,.10)'); p.fillStyle = g; p.fillRect(0, 0, w, h);}), {side: T.DoubleSide});
    for (const s of [-1, 1]) {add(root, quad, glass, 0, y, edge(s) + s * .01, gw, H, 1, 0).renderOrder = 6; add(root, quad, glass, s * (gw / 2 + .01), y, gz, gd, H, 1, Math.PI / 2).renderOrder = 6;}
    // Sun through the maple: bright window panes with leaf shadows on the floor and up the right-hand wall.
    const sun = new T.MeshBasicMaterial({map: texture('dapple'), color: '#ffe3ba', transparent: true, depthWrite: false, opacity: .46, vertexColors: true, ...additive});
    // Light is strongest at the glass and thins out across the floor.
    const patch = (corners, u, far = .30) => {const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(corners.flat(), 3)); g.setAttribute('uv', new T.Float32BufferAttribute([u, 0, u + .5, 0, u + .5, 1, u, 1], 2)); g.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, far, far, far, far, far, far], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const m = new T.Mesh(g, sun); m.renderOrder = 3; m.material.side = T.DoubleSide; root.add(m);};
    const pane = gw / across, reach = 3.3, lean = 1.4;
    for (let i = 0; i < across; i++) {const a = -gw / 2 + pane * i + .05, b = a + pane - .10, z = south + .12; patch([[a, .008, z], [b, .008, z], [b + lean, .008, z + reach], [a + lean, .008, z + reach]], i * .37 % 1);}
    const run = gd / deep;
    for (let i = 0; i < deep; i++) {
      const a = north + run * i + .05, b = a + run - .10, x = gw / 2 + .12, wx = W / 2 - .015;
      patch([[x, .008, b], [x, .008, a], [wx, .008, a + 1.1], [wx, .008, b + 1.1]], i * .41 % 1, 1);
      patch([[wx, 0, b + 1.1], [wx, 0, a + 1.1], [wx, .62, a + 1.32], [wx, .62, b + 1.32]], i * .41 % 1, .5);
    }
    // The month cut into a standing stone, like the museum's own name stone.
    const rock = images.namestone, slab = new T.CanvasTexture(canvas(rock.width, rock.height, (p, w, h) => {
      p.drawImage(rock, 0, 0); p.font = `800 ${Math.round(w * .185)}px ${SERIF}`; p.textAlign = 'center'; p.textBaseline = 'middle';
      p.fillStyle = 'rgba(0,0,0,.75)'; p.fillText(title, w * .49 - 3, h * .47 - 4); p.fillStyle = '#e9d6ad'; p.fillText(title, w * .49, h * .47);
    })); slab.colorSpace = T.SRGBColorSpace; slab.anisotropy = anisotropy;
    const tall = 1.02, stone = add(root, quad, new T.MeshBasicMaterial({map: slab, alphaTest: .4, alphaToCoverage: true}), plan.stone.x, tall / 2 - .015, plan.stone.z, tall * ratio('namestone'), tall); stone.renderOrder = 4; face(stone);
    add(root, quad, soft, plan.stone.x, .01, plan.stone.z, 1.9, .9, 1, 0, -Math.PI / 2).renderOrder = 3;
    way(0, D / 2, Math.PI);
    for (const slot of columns.values()) {const [x, z] = ahead(slot, .62); spots.push([x, H - .10, z, slot.turn]);}
    const parts = createParts({T, group: root, photos: {bench: images.bench}, anisotropy}); if (W > 13) parts.bench(root, W / 2 - .95, D / 2 - .62, Math.PI, 1.25);
  }

  function corridor() {
    const {W, D} = plan;
    const stone = flat('stonewall', D / (H * images.stonewall.width / images.stonewall.height), 1);
    for (const s of [-1, 1]) {
      add(solid, quad, stone, s * W / 2, H / 2, 0, D, H, 1, -s * Math.PI / 2);
    }
    add(solid, quad, flat('plaster', W / 2.4, H / 2.4, plaster), 0, H / 2, D / 2, W, H, 1, Math.PI);
    way(0, D / 2, Math.PI);
    const open = .46, side = (W - open) / 2;
    for (const s of [-1, 1]) add(solid, quad, flat('ceiling', side / 1.5, D / 1.5, '#e9cda6'), s * (open / 2 + side / 2), H, 0, side, D, 1, 0, Math.PI / 2);
    // A slot of sky down the middle and the sea at the end.
    const sky = texture('sea').clone(); sky.repeat.set(.10, .40); sky.offset.set(.62, .58); sky.needsUpdate = true;
    add(solid, quad, new T.MeshBasicMaterial({map: sky, color: '#ffffff'}), 0, H + .32, 0, open + .3, D, 1, 0, Math.PI / 2);
    many(solid, cube, oak, [[-open / 2, H + .13, 0, D, .30, .04, Math.PI / 2], [open / 2, H + .13, 0, D, .30, .04, Math.PI / 2]]);
    const sea = texture('sea').clone(); sea.repeat.set(1, .64); sea.offset.set(0, .36); sea.needsUpdate = true;
    add(solid, quad, new T.MeshBasicMaterial({map: sea}), -3.4, 3.78, -D / 2 - 3, 21, 7.56);
    many(solid, cube, oak, [[0, .06, -D / 2, W, .12, .12, 0], [0, H - .10, -D / 2, W, .20, .14, 0]]);
    const bars = [];
    for (const x of [-W / 2 + .06, -W / 6, W / 6, W / 2 - .06]) bars.push([x, H / 2, -D / 2, .07, H, .10, 0]);
    many(solid, post, oak, bars);
    // Plaster fins, each a real slab with its own shadow on the floor.
    const slab = many(solid, cube, flat('plaster', 1.3, 1.3, plaster), plan.fins.map(fin => [fin.x, 1.60, fin.z, fin.w, 3.20, fin.d, fin.turn]));
    blockers.push(slab);
    many(solid, quad, footShade, plan.fins.map(fin => [fin.x + Math.sin(fin.turn) * (fin.d / 2 + .006), .42, fin.z + Math.cos(fin.turn) * (fin.d / 2 + .006), fin.w, .84, 1, fin.turn]));
    // The backs, seen on the way out, wait for the season's murals; across the aisle and one step on hangs another one.
    for (let part = 0; part < MURAL_PARTS; part++) {
      const wall = new T.MeshBasicMaterial({color: '#f4eadb'}), backs = plan.fins.filter((_, i) => (Math.floor(i / 2) + i % 2) % MURAL_PARTS === part); wall.visible = false; murals.push(wall);
      many(solid, quad, wall, backs.map(fin => [...ahead(fin, -fin.d / 2 - .004), fin]).map(([x, z, fin]) => [x, 1.60, z, fin.w, 3.20, 1, fin.turn + Math.PI]));
    }
    many(solid, quad, footShade, plan.fins.map(fin => {const [x, z] = ahead(fin, -fin.d / 2 - .008); return [x, .42, z, fin.w, .84, 1, fin.turn + Math.PI];}), 1);
    many(root, quad, soft, plan.fins.map(fin => [fin.x, .008, fin.z, fin.w * 1.5, 1.5, 1, fin.turn, -Math.PI / 2]), 3);
    const warm = painted(canvas(128, 128, (p, w) => {const g = p.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,214,150,.34)'); g.addColorStop(1, 'rgba(255,214,150,0)'); p.fillStyle = g; p.fillRect(0, 0, w, w);}), additive);
    many(root, quad, warm, plan.fins.map(fin => [fin.x + Math.sin(fin.turn) * 1.5, .012, fin.z + Math.cos(fin.turn) * 1.5, 3.4, 2.6, 1, 0, -Math.PI / 2]), 4);
    many(root, quad, warm, [[0, .013, -D / 2 + 2.6, 7, 6, 1, 0, -Math.PI / 2]], 4);
    for (const fin of plan.fins) for (const along of [-.72, .72]) {const [x, z] = ahead(fin, .75, along); spots.push([x, H - .10, z, fin.turn]);}
    const letters = raisedLetters(T, title, 3.2, {color: '#e8c98f'});
    add(root, quad, letters, 0, .016, plan.D / 2 - 5.9, 1.9, .59, 1, 0, -Math.PI / 2).renderOrder = 5;
    const parts = createParts({T, group: root, photos: {bench: images.bench}, anisotropy}); parts.bench(root, 0, -D / 2 + 2.1, 0, 1.9);
  }

  /** The oak doorway back to the drawers. */
  function way(x, z, turn) {
    const nx = Math.sin(turn), nz = Math.cos(turn), at = by => [x + nx * by, z + nz * by];
    add(solid, cube, darkOak, at(.05)[0], 1.27, at(.05)[1], 1.9, 2.54, .10, turn);
    const door = add(root, quad, flat('door', 1, 1), at(.108)[0], 1.22, at(.108)[1], 1.68, 2.44, 1, turn); door.userData.exit = true; blockers.push(door);
    const sign = painted(canvas(512, 96, p => {p.fillStyle = '#3f3428'; p.font = `800 52px ${SERIF}`; p.textAlign = 'center'; p.textBaseline = 'middle'; p.fillText('서랍장으로', 256, 50);}));
    add(root, quad, sign, at(.02)[0], 2.86, at(.02)[1], 1.5, .28, 1, turn);
  }

  /** Oak frame, white mat, the room's picture, its label: four draw calls for all frames plus one per picture. */
  function hang() {
    const can = new T.CylinderGeometry(.046, .052, .15, 20, 1, false), stem = new T.CylinderGeometry(.011, .011, .10, 8);
    many(solid, stem, metal, spots.map(([x, y, z]) => [x, y + .055, z, 1, 1, 1, 0]));
    many(solid, can, metal, spots.map(([x, y, z, turn]) => [x, y - .05, z, 1, 1, 1, turn, .38]));
    many(solid, new T.CircleGeometry(.043, 18), lens, spots.map(([x, y, z, turn]) => [x - Math.sin(turn) * .029, y - .121, z - Math.cos(turn) * .029, 1, 1, 1, turn, Math.PI / 2 + .38]));
    const {slots} = plan;
    if (!slots.length) return;
    const front = (slot, by, w, h, dy = 0) => {const [x, z] = ahead(slot, by); return [x, slot.y + dy, z, w, h, 1, slot.turn];};
    many(shine, quad, pool, [...columns.values()].map(slot => {const [x, z] = ahead(slot, .012); return [x, (plan.kind === 'corridor' ? 3.18 : H - .02) - 1.5, z, Math.max(2.3, slot.w * 1.75), 3.0, 1, slot.turn];}), 2);
    many(shine, quad, soft, slots.map(slot => front(slot, .014, slot.w * 1.30, slot.h * 1.32, -.055)), 3);
    const frame = many(shine, cube, oak, slots.map(slot => {const [x, z] = ahead(slot, .035); return [x, slot.y, z, slot.w - .004, slot.h - .004, .066, slot.turn];}));
    frame.name = 'frames'; blockers.push(frame);
    const oakFrame = sliced(T, slots.length, FRAME); slots.forEach((slot, i) => oakFrame.put(i, slot, .070, slot.w, slot.h, 0, 175 * FRAME.metre));
    shine.add(new T.Mesh(oakFrame.geometry, new T.MeshBasicMaterial({map: texture('frame')})));
    // The cut edge of the mat and the shadow it drops on the paper, fitted to every picture.
    cuts = sliced(T, slots.length, {u: WINDOW.part, v: WINDOW.part, hollow: true});
    const cut = new T.Mesh(cuts.geometry, new T.MeshBasicMaterial({map: texture('window'), transparent: true, depthWrite: false})); cut.renderOrder = 5; cut.frustumCulled = false; shine.add(cut);
    // Labels: one geometry, one picture.
    const atlas = captionAtlas(T, rooms, anisotropy), position = [], uv = [], index = [];
    slots.forEach((slot, i) => {
      const w = slot.w - .30, h = w / atlas.aspect, y = slot.y - slot.h / 2 + .078 + h / 2, [u0, v0, u1, v1] = atlas.uv(i), base = i * 4;
      for (const [along, dy, u, v] of [[-w / 2, -h / 2, u0, v0], [w / 2, -h / 2, u1, v0], [w / 2, h / 2, u1, v1], [-w / 2, h / 2, u0, v1]]) {const [x, z] = ahead(slot, .074, along); position.push(x, y + dy, z); uv.push(u, v);}
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const labels = new T.BufferGeometry(); labels.setAttribute('position', new T.Float32BufferAttribute(position, 3)); labels.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); labels.setIndex(index);
    const text = new T.Mesh(labels, new T.MeshBasicMaterial({map: atlas.map, transparent: true, depthWrite: false})); text.renderOrder = 4; shine.add(text);
    const paper = new T.MeshBasicMaterial({color: '#e9dfcd'});
    slots.forEach((slot, i) => {
      const caption = (slot.w - .30) / atlas.aspect, w = slot.w - .30, h = slot.h - caption - .078 - .15 - .055, dy = slot.h / 2 - .15 - h / 2;
      const [x, y, z, , , , turn] = front(slot, .073, w, h, dy), mesh = add(shine, quad, paper, x, y, z, w, h, 1, turn);
      mesh.userData = {room: i, w, h, dy}; pictures.push(mesh); edge(i, w, h);
    });
  }

  function edge(i, w, h) {const lip = 10 * WINDOW.metre; cuts.put(i, plan.slots[i], .0745, w + lip * 2, h + lip * 2, pictures[i].userData.dy, 64 * WINDOW.metre);}
  /** Puts a loaded cover on its frame: the whole picture is shown, never cropped or stretched. */
  function show(i, map) {
    const mesh = pictures[i], {w, h} = mesh.userData, ratio = map.image.width / map.image.height, pw = Math.min(w, h * ratio);
    const material = new T.MeshBasicMaterial({map});
    for (const copy of [mesh, mesh.userData.twin]) if (copy) {copy.material = material; copy.scale.set(pw, pw / ratio, 1); copy.updateMatrixWorld();}
    edge(i, pw, pw / ratio);
  }
  /** A mural covers the whole back of its walls; what does not fit their shape is trimmed evenly. */
  function paint(part, map) {
    const wall = murals[part]; if (!wall) {map.dispose(); return;}
    const {w} = plan.fins[0], fit = w / 3.20 / (map.image.width / map.image.height);
    if (fit < 1) {map.repeat.x = fit; map.offset.x = (1 - fit) / 2;} else {map.repeat.y = 1 / fit; map.offset.y = (1 - 1 / fit) / 2;}
    wall.map = map; wall.visible = true; wall.needsUpdate = true;
  }
  // A dim upside-down copy under the see-through floor reads as polished stone.
  if (high) {
    const twin = new T.Group(), copies = [solid.clone(), shine.clone()]; twin.add(...copies); twin.scale.y = -1; twin.position.y = -.002; root.add(twin);
    copies[1].children.filter(child => child.userData.room !== undefined).forEach((copy, i) => {pictures[i].userData = {...pictures[i].userData, twin: copy};});
    add(root, quad, new T.MeshBasicMaterial({color: '#1d1916'}), 0, -8, 0, plan.W * 3, plan.D * 3, 1, 0, -Math.PI / 2);
  }
  /** Every picture goes to the graphics card before the first step, so nothing stutters on the way. */
  function warm(renderer) {for (const map of maps.values()) renderer.initTexture(map);}
  function dispose() {
    const seen = new Set();
    root.traverse(object => {
      if (object.isInstancedMesh) object.dispose();
      for (const item of [object.geometry, ...[].concat(object.material || [])]) if (item && !seen.has(item)) {seen.add(item); if (item.isMaterial) for (const value of Object.values(item)) if (value?.isTexture) value.dispose(); item.dispose();}
    });
    for (const map of maps.values()) map.dispose();
  }
  return {root, pictures, blockers, show, paint, warm, dispose};
}
