// Jeju dry-stone walls: every stone is its own faceted, porous basalt block, stacked one stone thick (외담).
// The surface is painted once in code and projected from three sides, so no stone shows a stretched or cut photo.

const TILE = 512;

function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = state + 0x6D2B79F5 >>> 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Tileable basalt: colour in RGB, relief height in alpha. */
export function basaltTexture(T, anisotropy = 4) {
  const random = randomFrom(20261223), size = TILE, height = new Float32Array(size * size), light = new Float32Array(size * size), warm = new Float32Array(size * size), lichen = new Float32Array(size * size);
  const layer = (cells, target, amount) => {
    const grid = Float32Array.from({length: cells * cells}, () => random() * 2 - 1), step = cells / size;
    for (let y = 0; y < size; y++) {
      const gy = y * step, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy), a = y0 * cells, b = (y0 + 1) % cells * cells;
      for (let x = 0; x < size; x++) {
        const gx = x * step, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % cells;
        const top = grid[a + x0] + (grid[a + x1] - grid[a + x0]) * sx, low = grid[b + x0] + (grid[b + x1] - grid[b + x0]) * sx;
        target[y * size + x] += (top + (low - top) * sy) * amount;
      }
    }
  };
  for (const [cells, amount] of [[8, .10], [20, .09], [48, .08], [120, .08], [256, .07]]) layer(cells, height, amount);
  for (const [cells, amount] of [[5, .5], [13, .35], [34, .2]]) layer(cells, warm, amount);
  for (const [cells, amount] of [[4, .55], [17, .4], [70, .35]]) layer(cells, lichen, amount);
  // Gas bubbles: many pinholes, few large hollows, each with a dark floor and a worn, lighter lower lip.
  for (let n = 0; n < 5200; n++) {
    const radius = .75 + 6.2 * Math.pow(random(), 7), stretch = 1 + random() * .9, turn = random() * Math.PI, cx = random() * size, cy = random() * size;
    const cos = Math.cos(turn), sin = Math.sin(turn), reach = Math.ceil(radius * stretch * 1.5), depth = .14 + Math.min(.5, radius * .085);
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const u = (dx * cos + dy * sin) / (radius * stretch), v = (dy * cos - dx * sin) / radius, d = Math.sqrt(u * u + v * v);
      if (d > 1.45) continue;
      const i = ((Math.floor(cy) + dy + size) % size) * size + (Math.floor(cx) + dx + size) % size;
      if (d < 1) { const k = 1 - d * d; height[i] -= depth * k; light[i] -= (.12 + depth * .62) * Math.min(1, k * 1.5); }
      else light[i] += .07 * (1.45 - d) / .45;
    }
  }
  const data = new Uint8Array(size * size * 4), byte = value => Math.max(0, Math.min(255, Math.round(value)));
  for (let i = 0; i < size * size; i++) {
    const tone = Math.max(.16, 1 + height[i] * .62 + light[i]), rust = Math.max(0, warm[i]) * 13, moss = Math.max(0, Math.min(1, (lichen[i] - .34) * 4)) * Math.max(0, 1 + light[i] * 2.4) * .55;
    const r = 138 * tone + rust, g = 133 * tone + rust * .4, b = 128 * tone - rust * .3;
    data[i * 4] = byte(r + (158 - r) * moss); data[i * 4 + 1] = byte(g + (160 - g) * moss); data[i * 4 + 2] = byte(b + (143 - b) * moss);
    data[i * 4 + 3] = byte(165 + height[i] * 170);
  }
  const map = new T.DataTexture(data, size, size, T.RGBAFormat);
  map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter; map.generateMipmaps = true;
  map.anisotropy = anisotropy; map.needsUpdate = true;
  return map;
}

/** One rounded block with a few broken faces; unit size, so an instance's scale is its size in metres. */
function rockGeometry(T, seed, detail = 4) {
  const random = randomFrom(seed), source = new T.IcosahedronGeometry(1, detail).attributes.position, power = 2.9 + random() * 1.5;
  const cuts = Array.from({length: 7}, () => { const n = new T.Vector3(random() - .5, random() - .5, random() - .5).normalize(); return {n, d: .46 + random() * .13}; });
  const waves = Array.from({length: 7}, (_, i) => ({n: new T.Vector3(random() - .5, random() - .5, random() - .5).normalize().multiplyScalar(2.1 + i * 1.35), p: random() * 6.28, a: .034 / (1 + i * .42)}));
  const index = [], points = [], seen = new Map(), dir = new T.Vector3();
  for (let i = 0; i < source.count; i++) {
    dir.fromBufferAttribute(source, i).normalize();
    const key = `${Math.round(dir.x * 1e4)},${Math.round(dir.y * 1e4)},${Math.round(dir.z * 1e4)}`;
    if (!seen.has(key)) {
      let r = .5 * Math.pow(Math.abs(dir.x) ** power + Math.abs(dir.y) ** power + Math.abs(dir.z) ** power, -1 / power);
      for (const {n, d} of cuts) { const facing = dir.dot(n); if (facing > .05) { const limit = d / facing, over = r - limit; if (over > -.03) r -= over > .03 ? over : (over + .03) ** 2 / .12; } }
      for (const {n, p, a} of waves) r += Math.sin(dir.dot(n) * 2.2 + p) * a;
      seen.set(key, points.length / 3); points.push(dir.x * r, dir.y * r, dir.z * r);
    }
    index.push(seen.get(key));
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3)); geometry.setIndex(index); geometry.computeVertexNormals();
  return geometry;
}

/** Basalt lit by the scene. `joints` darkens the sides where stones touch each other. */
export function basaltMaterial(T, map, {joints = false, relief = .013, tint = '#ffffff', tile = .55, honed = 0} = {}) {
  const material = new T.MeshStandardMaterial({map, color: tint, roughness: .97, metalness: 0});
  material.customProgramCacheKey = () => `drystone-${joints}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.uTile = {value: 1 / tile}; shader.uniforms.uRelief = {value: relief}; shader.uniforms.uHoned = {value: honed};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vRock; varying vec3 vRockNormal; varying vec3 vOwnNormal; varying float vLift;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vOwnNormal = normal; vLift = position.y; vec3 rockAt = position; vec3 rockFacing = normal; vec3 rockShift = vec3(0.0);
#ifdef USE_INSTANCING
rockAt = mat3(instanceMatrix) * position; rockFacing = mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)));
rockShift = fract(instanceMatrix[3].xyz * vec3(7.13, 11.71, 5.37)) * 3.0;
#endif
vRock = rockAt + rockShift; vRockNormal = normalize(rockFacing);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTile; uniform float uRelief; uniform float uHoned;
varying vec3 vRock; varying vec3 vRockNormal; varying vec3 vOwnNormal; varying float vLift;`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
vec4 basalt(vec3 at, vec3 side) { return texture2D(map, at.zy * uTile) * side.x + texture2D(map, at.xz * uTile) * side.y + texture2D(map, at.xy * uTile) * side.z; }`)
      .replace('#include <map_fragment>', `vec3 rockSide = pow(abs(normalize(vRockNormal)), vec3(5.0)); rockSide /= rockSide.x + rockSide.y + rockSide.z;
vec4 rockHere = basalt(vRock, rockSide); diffuseColor.rgb *= mix(rockHere.rgb, vec3(0.20, 0.19, 0.18), uHoned);
${joints ? `vec3 own = normalize(vOwnNormal);
float open = max(smoothstep(0.10, 0.80, abs(own.z)), smoothstep(0.30, 0.85, own.y) * vColor.g);
diffuseColor.rgb *= mix(0.13, 1.0, open) * mix(0.72, 1.0, smoothstep(-0.5, 0.1, vLift));` : ''}`)
      .replace('#include <color_fragment>', joints ? 'diffuseColor.rgb *= vColor.r;' : '#include <color_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 px = dFdx(vRock), py = dFdy(vRock), sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  float hx = (basalt(vRock + px, rockSide).a - rockHere.a) * uRelief, hy = (basalt(vRock + py, rockSide).a - rockHere.a) * uRelief;
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2)); }`);
  };
  return material;
}

/**
 * Stacks one InstancedMesh set for all walls: [x, z, width, depth, height] each.
 * Stones run the full thickness; small wedges fill the gaps; the crown stays uneven.
 */
export function buildDryWalls(T, parent, map, walls) {
  const random = randomFrom(4181), between = (a, b) => a + (b - a) * random(), KINDS = 9;
  const stones = Array.from({length: KINDS}, () => []), place = new T.Object3D(), core = new T.MeshBasicMaterial({color: '#151412'}), coreBox = new T.BoxGeometry(1, 1, 1);
  const add = (frame, x, y, z, w, h, d, top, tilt = 1) => {
    place.position.set(x, y, z); place.scale.set(w, h, d);
    place.rotation.set(between(-.06, .06) * tilt, between(-.10, .10) * tilt + (random() < .5 ? Math.PI : 0), between(-.09, .09) * tilt);
    place.updateMatrix();
    stones[Math.floor(random() * KINDS)].push({matrix: new T.Matrix4().multiplyMatrices(frame, place.matrix), shade: between(.62, 1.22), top});
  };
  for (const [x, z, width, depth, height] of walls) {
    const along = width > depth, long = Math.max(width, depth), thick = Math.min(width, depth);
    const frame = new T.Matrix4().makeRotationY(along ? 0 : Math.PI / 2).setPosition(x, 0, z);
    const hidden = new T.Mesh(coreBox, core);
    hidden.applyMatrix4(frame.clone().multiply(new T.Matrix4().makeScale(long - .20, height * .74, thick * .50).setPosition(0, height * .37, 0)));
    parent.add(hidden);
    const rows = Math.max(3, Math.round(height / .185));
    let base = -.03;
    for (let row = 0; row < rows; row++) {
      // Big stones carry the wall; courses get lighter towards the top.
      const course = height / rows * (row === 0 ? 1.22 : row === rows - 1 ? .86 : .97), last = row === rows - 1;
      let at = -long / 2 - (row % 2 ? .02 : 0);
      while (at < long / 2 - .05) {
        let size = course * between(1.05, row === 0 ? 2.35 : 2.0);
        if (long / 2 - at - size < .13) size = long / 2 - at;
        const tall = course * between(1.02, last ? 1.42 : 1.24);
        add(frame, at + size / 2, base + tall / 2 - .012, between(-.018, .018), size * 1.07, tall * 1.09, thick * between(.93, 1.10), last ? 1 : .25);
        if (!last && random() < .62) for (const side of [-1, 1]) if (random() < .7) add(frame, at + size, base + course * between(.80, 1.02), side * thick * between(.33, .40), between(.07, .13), between(.06, .11), between(.09, .15), .4, 3);
        if (last && random() < .30) add(frame, at + size * between(.25, .75), base + tall + .02, between(-.05, .05), between(.13, .25), between(.09, .15), thick * between(.42, .72), 1, 2.4);
        at += size;
      }
      base += course;
    }
  }
  const material = basaltMaterial(T, map, {joints: true}), color = new T.Color();
  stones.forEach((list, kind) => {
    if (!list.length) return;
    const mesh = new T.InstancedMesh(rockGeometry(T, 700 + kind * 37), material, list.length);
    list.forEach((stone, i) => { mesh.setMatrixAt(i, stone.matrix); mesh.setColorAt(i, color.setRGB(stone.shade, stone.top, 1, T.LinearSRGBColorSpace)); });
    mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); parent.add(mesh);
  });
}

/** A standing name stone: rough natural outline, one honed face with the name cut into it. */
export function buildNameStone(T, parent, map, {x, z, heading = 0, width = 1.62, height = .80, depth = .30, name}) {
  const root = new T.Group(); root.position.set(x, 0, z); root.rotation.y = heading; parent.add(root);
  const random = randomFrom(91), outline = [], steps = 76;
  for (let i = 0; i < steps; i++) {
    const a = i / steps * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = Math.pow(Math.abs(c) ** 4.6 + Math.abs(s) ** 4.6, -1 / 4.6);
    const wobble = 1 + Math.sin(a * 3 + 1.1) * .018 + Math.sin(a * 7 + .4) * .012 + (random() - .5) * .012;
    outline.push(new T.Vector2(c * r * width / 2 * wobble, s * r * height / 2 * wobble * (s > 0 ? 1 + c * .10 : 1)));
  }
  const body = new T.ExtrudeGeometry(new T.Shape(outline), {depth: depth - .09, bevelEnabled: true, bevelThickness: .045, bevelSize: .04, bevelOffset: -.04, bevelSegments: 4, curveSegments: 1});
  body.translate(0, height / 2 - .05, -(depth - .09) / 2);
  const stone = new T.Mesh(body, basaltMaterial(T, map, {relief: .004, tint: '#b3aea5', tile: .40, honed: .48}));
  stone.castShadow = stone.receiveShadow = true; root.add(stone);
  const face = new T.Mesh(new T.PlaneGeometry(width * .82, height * .50), carvedLetters(T, name, width * .82 / (height * .50)));
  face.position.set(0, height * .47, depth / 2 + .003); root.add(face);
  return [stone, face];
}

const SERIF = '"Nanum Myeongjo","Noto Serif KR","AppleMyungjo","Batang",serif';
/** Letters cut into stone: shadowed upper edge, lit lower edge, pale mineral inlay. */
function carvedLetters(T, text, ratio) {
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = Math.round(1280 / ratio);
  const p = canvas.getContext('2d'), fit = () => p.measureText(text).width;
  let size = canvas.height * .52; p.textAlign = 'center'; p.textBaseline = 'middle';
  do { p.font = `800 ${size}px ${SERIF}`; size *= .95; } while (fit() > canvas.width * .92);
  const at = (dx, dy, style, blur = 0) => { p.filter = blur ? `blur(${blur}px)` : 'none'; p.fillStyle = style; p.fillText(text, canvas.width / 2 + dx, canvas.height / 2 + dy); };
  at(-4, -5, 'rgba(0,0,0,.85)', 2); at(4, 5, 'rgba(255,250,236,.38)', 1); at(0, 0, '#e9dfc8');
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  return new T.MeshBasicMaterial({map, transparent: true, depthWrite: false, toneMapped: false});
}
/** Raised letters on the plaster facade with the shadow they throw. */
export function facadeLetters(T, text, ratio, {weight = 800, color = '#3f3428'} = {}) {
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = Math.round(1280 / ratio);
  const p = canvas.getContext('2d'); p.textAlign = 'center'; p.textBaseline = 'middle';
  let size = canvas.height * .66; do { p.font = `${weight} ${size}px ${SERIF}`; size *= .95; } while (p.measureText(text).width > canvas.width * .94);
  const at = (dx, dy, style, blur) => { p.filter = blur ? `blur(${blur}px)` : 'none'; p.fillStyle = style; p.fillText(text, canvas.width / 2 + dx, canvas.height / 2 + dy); };
  at(9, 11, 'rgba(58,42,24,.42)', 5); at(3, 4, 'rgba(58,42,24,.55)', 1); at(-1.5, -1.5, '#a48a62'); at(0, 0, color);
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  return new T.MeshBasicMaterial({map, transparent: true, depthWrite: false, toneMapped: false});
}
