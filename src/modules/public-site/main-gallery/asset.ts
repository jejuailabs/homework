import storage from '@/data/main-gallery-storage.json';

/** Home page gallery art lives in Firebase Storage (scripts/upload-main-gallery-assets.mjs); nothing ships with the app. */
export function galleryArt(name: string) {
  return `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${name}.webp`)}?alt=media&token=${storage.downloadToken}`;
}
