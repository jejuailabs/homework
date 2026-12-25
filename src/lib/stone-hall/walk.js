// First-person walk through one month: tap a picture to walk up to it, tap the floor to go there, or use keys and joystick.
// Draws only while something moves, so an open but quiet screen costs nothing.
import {loadGalleryImage} from '../gallery-image.js';
import {clear, corridorLayout, courtyardLayout, route} from './layout.js';
import {buildHall, HALL_IMAGES} from './scene.js';

const EYE = 1.62, KEYS = {ArrowUp: 'go', KeyW: 'go', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', KeyA: 'left', KeyD: 'right', KeyQ: 'turnLeft', KeyE: 'turnRight'};
const angle = value => Math.atan2(Math.sin(value), Math.cos(value));

/** Photographs of one hall. Call it early (while the drawers are on screen) and the walk opens at once. */
export async function loadHallImages(kind, urlOf) {
  return Object.fromEntries(await Promise.all(HALL_IMAGES[kind].map(async key => [key, await loadGalleryImage([urlOf(key)])])));
}

/**
 * @param {HTMLElement} host
 * @param {{T: any, kind: 'courtyard'|'corridor', rooms: {id: string, title: string, meta: string, source: string, cover: string|null}[], images: any, title: string, murals?: string[],
 *  start?: string|null, still?: boolean, label: string, onState: (state: any) => void, onEnter: (id: string) => void, onExit: () => void}} options
 */
export function createHallWalk(host, options) {
  const {T, kind, rooms, images, title} = options, plan = (kind === 'corridor' ? corridorLayout : courtyardLayout)(rooms.length);
  const narrow = () => host.clientWidth / Math.max(1, host.clientHeight) < .82;
  const high = !matchMedia('(pointer: coarse)').matches && host.clientWidth > 760;
  const renderer = new T.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
  renderer.outputColorSpace = T.SRGBColorSpace; renderer.toneMapping = T.NoToneMapping;
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('aria-label', options.label); host.appendChild(canvas);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(58, 1, .06, 90);
  scene.background = new T.Color('#cdb28c');
  const sunlight = new T.DirectionalLight('#ffe9c4', 2.6); sunlight.position.set(-4, 9, 5); scene.add(new T.HemisphereLight('#f4f0e4', '#7c6a52', 1.9), sunlight);
  const hall = buildHall({T, plan, rooms, images, title, high, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy())}); scene.add(hall.root); hall.root.updateMatrixWorld(true);
  const pos = new T.Vector2(plan.spawn.x, plan.spawn.z), held = new Set(), stats = {frames: 0, slow: 0, worst: 0, loaded: 0, calls: 0, triangles: 0};
  let yaw = 0, pitch = 0, eye = EYE, stick = {x: 0, y: 0}, trip = null, focus = -1, near = -1, raf = 0, then = 0, gone = false, failed = false, dpr = Math.min(devicePixelRatio || 1, high ? 1.75 : 2), wide = 0, idle = 0, pointer = null, hover = -1;
  const offs = [], on = (target, type, fn, more) => {target.addEventListener(type, fn, more); offs.push(() => target.removeEventListener(type, fn, more));};

  const state = () => options.onState({focus, near, moving: !!trip, loaded: stats.loaded, total: rooms.length, failed});
  const draw = () => {if (!raf && !gone && !document.hidden) raf = requestAnimationFrame(frame);};
  function fit() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.aspect = w / h; wide = narrow() ? 74 : 58; camera.fov = wide; camera.updateProjectionMatrix(); draw();
  }

  /** Walks along a path with a gentle start and stop; long ways go faster, never longer than about three seconds. */
  function go(target, look, then) {
    const path = route(plan, [pos.x, pos.y], target); if (!path) return false;
    const points = [[pos.x, pos.y], ...path], legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1])), length = legs.reduce((a, b) => a + b, 0);
    if (options.still) {pos.set(...target); if (look) {yaw = look.yaw; pitch = 0; eye = look.eye;} then?.(); draw(); state(); return true;}
    trip = {points, legs, length, look, then, at: 0, time: Math.max(.55, Math.min(3, .45 + length / 3.6)), yaw, pitch};
    state(); draw(); return true;
  }
  function stop() {if (trip) {trip = null; state();}}
  function visit(i) {
    const slot = plan.slots[i]; if (!slot) return;
    if (focus === i && !trip) {options.onEnter(rooms[i].id); return;}
    focus = -1;
    const {x, z, yaw: face} = slot.stand;
    // The view rises or sinks to the picture's own height, so it is seen straight on and never slanted.
    go([x, z], {yaw: face, eye: slot.y - .12}, () => {focus = i; state();});
  }
  function movePath(dt) {
    const t = trip; t.at = Math.min(1, t.at + dt / t.time);
    const s = t.at * t.at * (3 - 2 * t.at), walked = s * t.length; let left = walked, i = 0;
    while (i < t.legs.length - 1 && left > t.legs[i]) left -= t.legs[i++];
    const a = t.points[i], b = t.points[i + 1], k = t.legs[i] ? Math.min(1, left / t.legs[i]) : 1;
    pos.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
    // Look where the feet go on a long way, then turn to the picture.
    const remaining = t.length - walked, heading = Math.atan2(b[0] - a[0], -(b[1] - a[1])), turnIn = Math.min(2.6, t.length * .75);
    if (t.look) {
      const blend = Math.max(0, Math.min(1, 1 - remaining / turnIn)), settle = blend * blend * (3 - 2 * blend), aim = t.length > 3.2 && remaining > turnIn * .55 ? heading : t.look.yaw;
      yaw += angle(aim - yaw) * (1 - Math.exp(-dt * (4 + settle * 5))); pitch += (0 - pitch) * (1 - Math.exp(-dt * 5)); eye += ((aim === t.look.yaw ? t.look.eye : EYE) - eye) * (1 - Math.exp(-dt * 4.5));
      if (t.at >= 1 && (Math.abs(angle(t.look.yaw - yaw)) > .004 || Math.abs(t.look.eye - eye) > .006 || Math.abs(pitch) > .004)) return;
    }
    else eye += (EYE - eye) * (1 - Math.exp(-dt * 4));
    if (t.at >= 1) {trip = null; if (t.look) {yaw = t.look.yaw; pitch = 0; eye = t.look.eye;} t.then?.(); state();}
  }
  function moveKeys(dt) {
    const has = key => [...held].some(code => KEYS[code] === key) ? 1 : 0;
    const forward = has('go') - has('back') - stick.y, side = has('right') - has('left'), turn = has('turnRight') - has('turnLeft') + stick.x * .85;
    if (!forward && !side && !turn) return false;
    if (trip) stop(); if (focus >= 0) {focus = -1; state();}
    yaw += turn * dt * 1.7; pitch += (0 - pitch) * dt * 2; eye += (EYE - eye) * Math.min(1, dt * 4);
    const size = Math.max(1, Math.hypot(forward, side)), step = dt * 2.9 / size, dx = (Math.sin(yaw) * forward + Math.cos(yaw) * side) * step, dz = (-Math.cos(yaw) * forward + Math.sin(yaw) * side) * step;
    if (clear(plan, pos.x + dx, pos.y + dz)) pos.set(pos.x + dx, pos.y + dz); else if (clear(plan, pos.x + dx, pos.y)) pos.x += dx; else if (clear(plan, pos.x, pos.y + dz)) pos.y += dz;
    return true;
  }
  /** The picture the visitor is looking at, for the button at the bottom. */
  function look() {
    let best = -1, score = Infinity;
    plan.slots.forEach((slot, i) => {
      const dx = slot.x - pos.x, dz = slot.z - pos.y, far = Math.hypot(dx, dz); if (far > 4.4) return;
      if (dx * Math.sin(slot.turn) + dz * Math.cos(slot.turn) > -.3) return;
      const off = Math.abs(angle(Math.atan2(dx, -dz) - yaw)) + Math.abs(Math.atan2(slot.y - eye, far) - pitch); if (off > .5) return;
      if (off * 3 + far * .3 < score) {score = off * 3 + far * .3; best = i;}
    });
    if (best !== near) {near = best; state();}
  }
  function frame(now) {
    raf = 0; if (gone) return;
    const gap = then ? now - then : 16.7, dt = Math.min(.05, gap / 1000), before = !!trip;
    if (then) {stats.frames++; if (gap > 34) stats.slow++; stats.worst = Math.max(stats.worst, gap); idle += gap > 26 ? 1 : -.25; idle = Math.max(0, idle); if (idle > 14 && dpr > 1) {dpr = Math.max(1, dpr * .8); idle = 0; fit();}}
    if (trip) movePath(dt); const moving = moveKeys(dt) || !!trip;
    camera.position.set(pos.x, eye, pos.y); camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    if (moving || before) look();
    renderer.render(scene, camera); stats.calls = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles;
    if (moving) {then = now; draw();} else then = 0;
  }

  const ray = new T.Raycaster(), ndc = new T.Vector2(), ground = new T.Plane(new T.Vector3(0, 1, 0), 0), spot = new T.Vector3();
  function hit(event) {
    const box = canvas.getBoundingClientRect(); ndc.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2); ray.setFromCamera(ndc, camera);
    const first = ray.intersectObjects(hall.blockers, false)[0];
    if (first?.object.name === 'frames') {const slot = plan.slots[first.instanceId]; if (ray.ray.direction.x * Math.sin(slot.turn) + ray.ray.direction.z * Math.cos(slot.turn) < 0) return {room: first.instanceId};}
    if (first?.object.userData.exit) return {exit: true};
    const floor = ray.ray.intersectPlane(ground, spot);
    return floor && (!first || spot.distanceTo(camera.position) < first.distance) ? {floor: [spot.x, spot.z]} : {};
  }
  on(canvas, 'pointerdown', event => {if (pointer || event.pointerType === 'mouse' && event.button) return; canvas.focus({preventScroll: true}); pointer = {id: event.pointerId, x: event.clientX, y: event.clientY, sx: event.clientX, sy: event.clientY, drag: false}; canvas.setPointerCapture(event.pointerId);});
  on(canvas, 'pointermove', event => {
    if (pointer?.id !== event.pointerId) {if (event.pointerType === 'mouse' && !trip) {const over = hit(event), next = over.room ?? -1; canvas.style.cursor = next >= 0 || over.exit ? 'pointer' : over.floor ? 'crosshair' : 'grab'; if (next !== hover) hover = next;} return;}
    if (Math.hypot(event.clientX - pointer.sx, event.clientY - pointer.sy) > 6) pointer.drag = true;
    if (pointer.drag) {stop(); const speed = camera.fov * Math.PI / 180 / host.clientHeight; yaw -= (event.clientX - pointer.x) * speed; pitch = Math.max(-.7, Math.min(.9, pitch + (event.clientY - pointer.y) * speed)); canvas.style.cursor = 'grabbing'; look(); draw();}
    pointer.x = event.clientX; pointer.y = event.clientY;
  });
  on(canvas, 'pointerup', event => {
    if (pointer?.id !== event.pointerId) return; const tap = !pointer.drag; pointer = null; canvas.style.cursor = 'grab'; if (!tap) return;
    const target = hit(event);
    if (target.room !== undefined) visit(target.room); else if (target.exit) options.onExit();
    else if (target.floor) {
      // A tap on a spot behind the glass or a wall goes as near as feet can.
      let [x, z] = target.floor; for (let i = 0; i < 40 && !clear(plan, x, z, .3); i++) {x += (pos.x - x) * .08; z += (pos.y - z) * .08;}
      focus = -1; if (clear(plan, x, z)) go([x, z], null);
    }
  });
  on(canvas, 'pointercancel', () => {pointer = null;});
  on(canvas, 'wheel', event => {event.preventDefault(); if (trip) return; const step = -Math.sign(event.deltaY) * 1.1, x = pos.x + Math.sin(yaw) * step, z = pos.y - Math.cos(yaw) * step; if (clear(plan, x, z)) {focus = -1; go([x, z], null);}}, {passive: false});
  const typing = target => target?.matches?.('input,textarea,select,[contenteditable]');
  on(window, 'keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
    if (event.key === 'Enter' && event.target === canvas) {const i = focus >= 0 ? focus : near; if (i >= 0) visit(i); return;}
    if (KEYS[event.code]) {held.add(event.code); event.preventDefault(); draw();}
  });
  on(window, 'keyup', event => held.delete(event.code)); on(window, 'blur', () => held.clear());
  on(document, 'visibilitychange', () => {held.clear(); then = 0; draw();});
  on(canvas, 'webglcontextlost', event => {event.preventDefault(); failed = true; state();});
  on(canvas, 'webglcontextrestored', () => {failed = false; state(); draw();});
  const watch = new ResizeObserver(fit); watch.observe(host); fit();

  // Covers arrive nearest first, six at a time; a room without a picture keeps its paper.
  const queue = rooms.map((_, i) => i).filter(i => rooms[i].cover).sort((a, b) => {const far = i => Math.hypot(plan.slots[i].x - pos.x, plan.slots[i].z - pos.y); return far(a) - far(b);});
  const worker = async () => {
    for (let i = queue.shift(); i !== undefined && !gone; i = queue.shift()) {
      try {
        const image = await loadGalleryImage([rooms[i].cover]); if (gone) return;
        const map = new T.Texture(image); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4; map.needsUpdate = true; renderer.initTexture(map); hall.show(i, map);
      } catch { /* the paper stays */ }
      stats.loaded++; draw(); if (stats.loaded % 6 === 0 || !queue.length) state();
    }
  };
  const loading = Promise.all(Array.from({length: 6}, worker));
  // The murals are behind the visitor, so they come last and never hold the door.
  void loading.then(() => (options.murals ?? []).forEach(async (url, part) => {
    try {const image = await loadGalleryImage([url]); if (gone) return; const map = new T.Texture(image); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4; map.needsUpdate = true; renderer.initTexture(map); hall.paint(part, map); draw();} catch { /* the plaster stays */ }
  }));

  // Coming back from a 전시실 continues in front of it; otherwise a short step into the hall.
  const back = rooms.findIndex(room => room.id === options.start);
  if (back >= 0) {const slot = plan.slots[back]; pos.set(slot.stand.x, slot.stand.z); yaw = slot.stand.yaw; eye = slot.y - .12; focus = back;}
  hall.warm(renderer); camera.position.set(pos.x, eye, pos.y); camera.rotation.set(0, -yaw, 0, 'YXZ'); renderer.compile(scene, camera);
  state(); draw();
  return {
    arrive() {if (back < 0) go([plan.spawn.x, plan.spawn.z - .75], null);},
    visit, next(step) {const from = focus >= 0 ? focus : near, count = rooms.length; if (count) visit(from < 0 ? 0 : (from + step + count) % count);},
    enter(i) {if (rooms[i]) options.onEnter(rooms[i].id);},
    setStick(x, y) {stick = {x, y}; draw();}, home() {focus = -1; go([plan.spawn.x, plan.spawn.z - .75], {yaw: 0, eye: EYE});},
    loading, stats, plan, at: () => ({x: pos.x, z: pos.y, yaw, pitch, focus}),
    dispose() {gone = true; cancelAnimationFrame(raf); watch.disconnect(); offs.forEach(off => off()); hall.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); canvas.remove();},
  };
}
