import storage from '@/data/hall-exhibition-storage.json';

/** Months whose 회랑 has murals on the backs of its walls: mural-<month>-<a|b|c>.webp, and -m for phones. */
const MURAL_MONTHS = [12];
export const muralFiles = (month: number, small: boolean) => MURAL_MONTHS.includes(month) ? ['a', 'b', 'c'].map(part => `mural-${month}-${part}${small ? '-m' : ''}.webp`) : [];

/** Photographs and drawer clips of the 서랍장·중정·회랑 live in Firebase Storage under one shared download token; nothing ships with the app. */
export function hallAssetUrl(path: string) {
  const override = process.env.NEXT_PUBLIC_HALL_EXHIBITION_ASSET_BASE;
  if (override) return `${override.replace(/\/$/, '')}/${path}`;
  return `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${path}`)}?alt=media&token=${storage.downloadToken}`;
}
