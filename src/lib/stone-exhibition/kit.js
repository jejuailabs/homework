import {buildExterior} from './exterior.js';
import {buildRoom, STONE_PAGE_SIZE} from './room.js';

// Repeating photographs become power-of-two squares, the size every graphics driver builds distant copies of reliably.
const TILED = new Set(['oak', 'floor', 'basalt', 'plaster']);
function squared(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  canvas.getContext('2d').drawImage(image, 0, 0, 1024, 1024);
  return canvas;
}

/** Loads every photograph of the museum first: the scene is shaped from them (stone relief, wall tops, seamless sky). */
export async function loadStonePhotos(urls) {
  return Object.fromEntries(await Promise.all(Object.entries(urls).map(([key, url]) => new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve([key, TILED.has(key) ? squared(image) : image]);
    image.onerror = () => reject(new Error(`stone photo: ${key}`));
    image.src = url;
  }))));
}

/** What the shared walking runtime needs to know about 돌담 너머 미술관: its two scenes, its light and its page size. */
export function createStoneKit(photos, {english = false, roomTitle = ''} = {}) {
  return {
    pageSize: STONE_PAGE_SIZE, buildRoom, buildExterior, context: {photos, english, roomTitle},
    canvasLabel: english ? 'Stone wall gallery. Drag to look around, arrow keys to walk.' : '돌담 전시 공간. 화면을 끌어 둘러보고 방향키로 걸어 보세요.',
    // The photographs already carry their own light, so nothing re-grades them.
    toneMapping: T => T.NoToneMapping,
    light({T, scene, hemisphere, sun, outdoor}) {
      scene.background = new T.Color(outdoor ? '#c1d1d5' : '#d5c8ac');
      scene.fog = outdoor ? new T.FogExp2('#b8c8c6', .014) : null;
      hemisphere.color.set(outdoor ? '#e3edf0' : '#fff2dd'); hemisphere.groundColor.set(outdoor ? '#b0aa91' : '#a89c8b');
      hemisphere.intensity = outdoor ? 1.66 : 1.58;
      sun.color.set(outdoor ? '#ffe9ce' : '#fff3dd'); sun.intensity = outdoor ? 2.35 : 1.23;
      sun.position.set(...(outdoor ? [-8, 9, 9] : [-3.1, 7, 3.8]));
      const half = outdoor ? 14 : 8;
      Object.assign(sun.shadow.camera, {left: -half, right: half, top: half, bottom: -half, far: 48});
      sun.shadow.camera.updateProjectionMatrix();
    },
  };
}
