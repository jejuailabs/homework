import {loadGalleryImage} from '../gallery-image.js';
import {buildExterior} from './exterior.js';
import {loadLetterFont} from './lettering.js';
import {STONE_PAGE_SIZE} from './layout.js';
import {buildRoom} from './room.js';

// Repeating photographs become power-of-two squares, the size every graphics driver builds distant copies of reliably.
const TILED = new Set(['oak', 'floor', 'basalt']);
function squared(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  canvas.getContext('2d').drawImage(image, 0, 0, 1024, 1024);
  return canvas;
}

/** Loads every photograph of the museum, and the serif for the words on its walls, before the scene is built. */
export async function loadStonePhotos(urls, words = '') {
  const font = loadLetterFont(words);
  const photos = Object.fromEntries(await Promise.all(Object.entries(urls).map(async ([key, url]) => {
    const image = await loadGalleryImage([url]);
    return [key, TILED.has(key) ? squared(image) : image];
  })));
  await font;
  return photos;
}

/** What the shared walking runtime needs to know about 돌담 너머 미술관: its two scenes, its light and its page size. */
export function createStoneKit(photos, {english = false, roomTitle = ''} = {}) {
  return {
    pageSize: STONE_PAGE_SIZE, maxPixelRatio: 2, buildRoom, buildExterior, context: {photos, english, roomTitle},
    canvasLabel: english ? 'Stone wall gallery. Drag to look around, arrow keys to walk.' : '돌담 전시 공간. 화면을 끌어 둘러보고 방향키로 걸어 보세요.',
    // The photographs already carry their own light, so nothing re-grades them.
    toneMapping: T => T.NoToneMapping,
    light({T, scene, hemisphere, sun, outdoor, player}) {
      // The photo cat carries daylight; outside it takes on the dusk.
      player.traverse(obj => { if (obj.isSprite) obj.material.color.set(outdoor ? '#e6d3cb' : '#ffffff'); });
      scene.background = new T.Color(outdoor ? '#3f6fc0' : '#d5c8ac');
      scene.fog = null;
      hemisphere.color.set(outdoor ? '#d3dcf6' : '#fff2dd'); hemisphere.groundColor.set(outdoor ? '#c08d58' : '#a89c8b');
      hemisphere.intensity = outdoor ? 1.66 : 1.58;
      sun.color.set(outdoor ? '#ffe9ce' : '#fff3dd'); sun.intensity = outdoor ? 2.35 : 1.23;
      sun.position.set(...(outdoor ? [-8, 9, 9] : [-3.1, 7, 3.8]));
      const half = outdoor ? 14 : 8;
      Object.assign(sun.shadow.camera, {left: -half, right: half, top: half, bottom: -half, far: 48});
      sun.shadow.camera.updateProjectionMatrix();
    },
  };
}
