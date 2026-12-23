import assert from 'node:assert/strict';
import test from 'node:test';
import {loadGalleryImage, loadGalleryTexture} from './gallery-image.js';

// A browser stand-in: `blocked` addresses fail as a CORS image (stale cached copy), `missing` ones fail everywhere.
function browser({blocked = [], missing = []}) {
  const log = [];
  class FakeImage extends EventTarget {
    set src(value) { log.push(value); queueMicrotask(() => this.dispatchEvent(new Event(blocked.includes(value) || missing.includes(value) ? 'error' : 'load'))); this.shown = value; }
  }
  const saved = {Image: globalThis.Image, fetch: globalThis.fetch, create: URL.createObjectURL, revoke: URL.revokeObjectURL, document: globalThis.document};
  globalThis.Image = FakeImage;
  globalThis.fetch = async (url, options) => { log.push(`fetch ${url} ${options.cache}`); return missing.includes(url) ? {ok: false, status: 404} : {ok: true, blob: async () => url}; };
  URL.createObjectURL = url => `blob:${url}`; URL.revokeObjectURL = () => {};
  globalThis.document = {createElement: () => ({getContext: () => ({fillRect() {}})})};
  return {log, restore() { Object.assign(globalThis, {Image: saved.Image, fetch: saved.fetch, document: saved.document}); URL.createObjectURL = saved.create; URL.revokeObjectURL = saved.revoke; }};
}

test('a gallery picture blocked by a cached copy is fetched again past the cache', async () => {
  const world = browser({blocked: ['thumb']});
  try {
    assert.equal((await loadGalleryImage(['thumb', 'big'])).shown, 'blob:thumb');
    assert.deepEqual(world.log, ['thumb', 'fetch thumb reload', 'blob:thumb']);
  } finally { world.restore(); }
});

test('a missing thumbnail falls back to the large picture; with neither the frame keeps its paper', async () => {
  const world = browser({missing: ['thumb', 'big2']});
  class Texture { userData = {}; dispose() { this.disposed = true; } }
  try {
    assert.equal((await loadGalleryImage(['thumb', undefined, 'big'])).shown, 'big');
    await assert.rejects(loadGalleryImage(['thumb', 'big2']));
    const good = await new Promise((resolve, reject) => { const t = loadGalleryTexture({Texture}, ['big'], resolve, reject, {paper: true}); assert.ok(t.image && t.userData.pending); });
    assert.equal(good.image.shown, 'big'); assert.equal(good.userData.pending, false); assert.ok(good.disposed);
    let bad; await new Promise(resolve => { bad = loadGalleryTexture({Texture}, ['thumb'], undefined, resolve, {paper: true}); });
    assert.ok(bad.image && bad.userData.pending);
  } finally { world.restore(); }
});
