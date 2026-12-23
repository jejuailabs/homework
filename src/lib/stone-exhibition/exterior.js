import {EAVE, entranceDepth, FACADE, PHOTO, placePixel} from './entrance-depth.js';
import {letterMaterial, splitTitle} from './lettering.js';

// The entrance: one 4K dusk photograph unfolded into real depth (entrance-depth.js), so it keeps its full sharpness while
// the visitor walks between the stone walls towards the lit door.
const START = {x: 1.35, z: -7.4};

function ticks(from, to, inner, outer, extra) {
  const values = new Set(extra);
  for (let v = from; v < 0; v += outer) values.add(v);
  for (let v = 0; v < to[0]; v += inner) values.add(v);
  for (let v = to[0]; v <= to[1]; v += outer) values.add(v);
  return [...values].sort((a, b) => a - b);
}
// Each point looks up its own place in the photograph, so outlines stay exact however coarse the mesh is.
// Outside the picture, sky and sea run on while stones and paving are mirrored.
const VERTEX = `varying vec3 vPlace; void main() { vPlace = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAGMENT = `uniform sampler2D map; uniform vec2 size; uniform vec4 lens; varying vec3 vPlace;
float mirrored(float v) { v = mod(abs(v), 2.0); return v > 1.0 ? 2.0 - v : v; }
void main() {
  vec2 at = vec2(lens.x + lens.z * vPlace.x / -vPlace.z, lens.y - lens.z * (vPlace.y - lens.w) / -vPlace.z) / size;
  at.x = at.y < 0.521 ? clamp(at.x, 0.001, 0.999) : mirrored(at.x);
  at.y = at.y < 0.0 ? 0.001 : mirrored(at.y);
  gl_FragColor = vec4(texture2D(map, vec2(at.x, 1.0 - at.y)).rgb, 1.0);
  #include <colorspace_fragment>
}`;

function photoStage(T, map) {
  const {width, height, centreX, horizon, focal, eye} = PHOTO;
  const xs = ticks(-1500, [width, width + 1500], 16, 50, [538, 550, 1322, 1323, 2543, 2544, 3297, 3309, width]);
  const ys = ticks(-240, [height, height + 480], 12, 40, [749, 750, 894, 895, height]);
  const position = new Float32Array(xs.length * ys.length * 3), index = [];
  let n = 0;
  for (const y of ys) for (const x of xs) position.set(placePixel(x, y, entranceDepth(x, y)), n++ * 3);
  for (let j = 1; j < ys.length; j++) for (let i = 1; i < xs.length; i++) {
    const d = j * xs.length + i, c = d - 1, b = d - xs.length, a = b - 1;
    index.push(a, c, b, b, c, d);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(position, 3)); geometry.setIndex(index);
  // `map` is also set on the material itself: the stage clean-up releases textures it finds there.
  const material = new T.ShaderMaterial({vertexShader: VERTEX, fragmentShader: FRAGMENT, side: T.DoubleSide, toneMapped: false,
    uniforms: {map: {value: map}, size: {value: new T.Vector2(width, height)}, lens: {value: new T.Vector4(centreX, horizon, focal, eye)}}});
  material.map = map;
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.raycast = () => {};
  return mesh;
}

export function buildExterior(C) {
  const {T, group, photos, english, roomTitle} = C, anisotropy = C.anisotropy || 4;
  const map = new T.Texture(photos.entrance); map.colorSpace = T.SRGBColorSpace; map.anisotropy = anisotropy; map.needsUpdate = true;
  group.add(photoStage(T, map));

  const sheet = new T.PlaneGeometry(1, 1);
  /** A flat sheet over a rectangle of the photograph (centre and size in its pixels). */
  const over = (x, y, w, h, depth, material) => {
    const mesh = new T.Mesh(sheet, material); mesh.position.set(...placePixel(x, y, depth));
    mesh.scale.set(w / PHOTO.focal * depth, h / PHOTO.focal * depth, 1); group.add(mesh); return mesh;
  };
  const name = english ? 'Beyond the Stone Wall' : '돌담 너머 미술관', title = (roomTitle || '').trim();
  const titleLines = (size, limit) => splitTitle(title, limit).map(text => ({text, size, spacing: size * .02}));
  // Wide screens: the name on the left plaster wall, the exhibition on the right one.
  const wall = [over(936, 1052, 700, 260, FACADE - .06, letterMaterial(T, [
    {text: name, size: 268, spacing: 10}, {text: english ? '돌담 너머 미술관' : 'BEYOND THE STONE WALL', size: 74, weight: 600, spacing: 16, gap: 26}], 700 / 260, 'wall', anisotropy))];
  if (title) wall.push(over(2912, 1052, 700, 260, FACADE - .06, letterMaterial(T, titleLines(248, 11), 700 / 260, 'wall', anisotropy)));
  // Phones only see the entrance itself, so the same words stand on the roof edge above it.
  const sign = over(PHOTO.centreX, 634, 860, 232, EAVE - .05, letterMaterial(T, [
    {text: name, size: 226, spacing: 8}, ...(title ? [{text: title, size: 138, weight: 600, spacing: 4, gap: 20}] : [])], 860 / 232, 'sign', anisotropy));

  const door = over(PHOTO.centreX, 1130, 1190, 470, FACADE - .1, new T.MeshBasicMaterial({visible: false}));
  const narrowStart = [.62, START.z];
  return {
    spawn: [START.x, START.z], narrowSpawn: narrowStart, yaw: 0, bounds: [-2.25, 2.25, -15.9, -5.2],
    solids: [], targets: [{mesh: door, kind: 'enter'}], camera: {pitch: 0},
    /** The camera follows on a rail between the walls and never turns past the photograph. */
    rail: {
      tilt: .04,
      // How far one may turn before the edge of the photograph comes into view: little on wide screens, more on phones.
      turn(camera, z) {
        const edge = Math.atan(PHOTO.centreX / PHOTO.focal), seen = Math.atan(Math.min(2050 * camera.aspect, 3700) / 2 / PHOTO.focal);
        return Math.min(.14, Math.max(.04, edge - seen + .022 + Math.max(0, START.z - z) * .004));
      },
      place(camera, {x, z, yaw, tilt}) {
        const visible = Math.min(2050, 3700 / camera.aspect), wide = visible * camera.aspect > 2700;
        const forward = Math.max(0, START.z - z), start = camera.aspect < .82 ? narrowStart[0] : START.x;
        camera.position.set((x - start) * .12, PHOTO.eye, -forward * .27);
        camera.rotation.set(tilt + (PHOTO.horizon - PHOTO.height / 2) / PHOTO.focal, -yaw, 0, 'YXZ');
        camera.fov = Math.atan(visible / 2 / PHOTO.focal) * 360 / Math.PI;
        for (const mesh of wall) mesh.visible = wide;
        sign.visible = !wide;
      },
    },
  };
}
