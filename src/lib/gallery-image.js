// Pictures for the 3D halls and their art screens. WebGL and canvas may only use a picture fetched with CORS, but the
// browser may answer from the copy an ordinary <img> cached without CORS headers and then block it. A blocked picture is
// therefore fetched again past the cache, and after that the next address (the full-size picture) is tried.

function show(image, src) {
  return new Promise((resolve, reject) => {
    const done = ok => { image.removeEventListener('load', loaded); image.removeEventListener('error', failed); if (ok) resolve(image); else reject(new Error('gallery image')); };
    const loaded = () => done(true), failed = () => done(false);
    image.addEventListener('load', loaded); image.addEventListener('error', failed);
    image.crossOrigin = 'anonymous'; image.src = src;
  });
}

async function showFresh(image, url) {
  const response = await fetch(url, {mode: 'cors', credentials: 'omit', cache: 'reload'});
  if (!response.ok) throw new Error(`gallery image ${response.status}`);
  const address = URL.createObjectURL(await response.blob());
  try { return await show(image, address); } finally { URL.revokeObjectURL(address); }
}

/**
 * Loads the first address that works into `image`.
 * @param {(string | null | undefined)[]} urls
 * @param {HTMLImageElement} [image]
 * @returns {Promise<HTMLImageElement>}
 */
export async function loadGalleryImage(urls, image = new Image()) {
  let reason = new Error('gallery image');
  for (const url of new Set(urls)) {
    if (!url) continue;
    try { return await show(image, url); } catch { /* blocked or missing: ask the server itself */ }
    try { return await showFresh(image, url); } catch (error) { reason = error; }
  }
  throw reason;
}

/**
 * TextureLoader.load with the recovery above. `paper` shows a sheet of cream paper until the picture arrives, and keeps
 * it if none does: a texture without a picture would be drawn black. `userData.pending` is true meanwhile.
 * @param {any} T
 * @param {(string | null | undefined)[]} urls
 * @param {(texture: any) => void} [onLoad]
 * @param {(error: unknown) => void} [onError]
 * @param {{paper?: boolean}} [options]
 */
export function loadGalleryTexture(T, urls, onLoad, onError, {paper = false} = {}) {
  const texture = new T.Texture();
  if (paper) {
    const sheet = document.createElement('canvas'); sheet.width = sheet.height = 2;
    const pen = sheet.getContext('2d'); pen.fillStyle = '#efe8d9'; pen.fillRect(0, 0, 2, 2);
    texture.image = sheet; texture.needsUpdate = true; texture.userData.pending = true;
  }
  loadGalleryImage(urls).then(image => {
    // The paper's GPU storage has its own size, so it is released before the picture takes its place.
    if (paper) texture.dispose();
    texture.image = image; texture.userData.pending = false; texture.needsUpdate = true;
    onLoad?.(texture);
  }, error => onError?.(error));
  return texture;
}
