import storage from '@/data/hall-exhibition-storage.json';

/** The three murals of a month on the backs of the 회랑 walls; phones get the smaller -m copies. */
export const muralFiles = (month: number, small: boolean) => ['a', 'b', 'c'].map(part => `mural-${month}-${part}${small ? '-m' : ''}.webp`);

/** Photographs and drawer clips of the 서랍장·중정·회랑 live in Firebase Storage under one shared download token; nothing ships with the app. */
export function hallAssetUrl(path: string) {
  const override = process.env.NEXT_PUBLIC_HALL_EXHIBITION_ASSET_BASE;
  if (override) return `${override.replace(/\/$/, '')}/${path}`;
  return `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${path}`)}?alt=media&token=${storage.downloadToken}`;
}
