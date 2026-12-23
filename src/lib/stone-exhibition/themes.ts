import storage from '@/data/stone-exhibition-storage.json';
import {isSpaceTheme, type SpaceTheme} from '@/lib/space-exhibition/themes';

/** 돌담 너머 미술관: the calm stone-and-oak museum new exhibitions open in (see DEFAULT_HALL). */
export type StoneTheme = 'stone';
export const isStoneTheme = (value: unknown): value is StoneTheme => value === 'stone';
/** Rooms drawn by the shared walking world (space-exhibition-world.tsx). */
export type WalkTheme = SpaceTheme | StoneTheme;
export const isWalkTheme = (value: unknown): value is WalkTheme => isStoneTheme(value) || isSpaceTheme(value);

export const STONE_THEME_TEXT = {ko: '돌담 너머 미술관', en: 'Beyond the Stone Wall', koHint: '돌담과 나무 천장, 작품이 차분히 돋보이는 전시실', enHint: 'Stone, oak and quiet walls for the works'};

const PHOTOS = ['basalt', 'floor', 'oak', 'plaster', 'bay', 'bench', 'vase', 'door', 'grass', 'ground', 'campus-front', 'coast-pano'];

/** Photographs live in Firebase Storage under one shared download token; nothing ships with the app. */
export function stoneAssetUrl(path: string) {
  const override = process.env.NEXT_PUBLIC_STONE_EXHIBITION_ASSET_BASE;
  if (override) return `${override.replace(/\/$/, '')}/${path}`;
  return `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${path}`)}?alt=media&token=${storage.downloadToken}`;
}
export const stonePhotoUrls = () => Object.fromEntries(PHOTOS.map(name => [name, stoneAssetUrl(`${name}.webp`)]));
/** Exterior picture used on the hall and theme cards. */
export const stoneThemePreview = () => stoneAssetUrl('preview-4.webp');
/** The same picture at full size, for the hall screen that fills the window (the card picture is only 960 px wide). */
export const stoneLobbyPicture = () => ({src: stoneAssetUrl('lobby-front-1920.webp'), srcSet: `${stoneAssetUrl('lobby-front-1920.webp')} 1920w, ${stoneAssetUrl('lobby-front-3840.webp')} 3840w`, sizes: 'max(100vw, 150vh)'});
