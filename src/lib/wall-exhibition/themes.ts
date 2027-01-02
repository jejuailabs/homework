import storage from '@/data/wall-exhibition-storage.json';

/** 한 벽 전시실: rooms of 돌담 너머 미술관 where up to 30 works hang on one lit wall, with nothing to walk. */
export const WALL_THEMES = ['wall-classic', 'wall-white', 'wall-hanok', 'wall-dark', 'wall-dolsum'] as const;
export type WallTheme = typeof WALL_THEMES[number];
export const isWallTheme = (value: unknown): value is WallTheme => WALL_THEMES.includes(value as WallTheme);

export const WALL_THEME_TEXT: Record<WallTheme, {ko: string; en: string; koHint: string; enHint: string}> = {
  'wall-classic': {ko: '클래식 미술관', en: 'Classic museum', koHint: '초록 벽과 금빛 액자', enHint: 'Green wall, gold frames'},
  'wall-white': {ko: '화이트 갤러리', en: 'White gallery', koHint: '환한 흰 벽과 원목 액자', enHint: 'Bright wall, oak frames'},
  'wall-hanok': {ko: '한옥 갤러리', en: 'Hanok gallery', koHint: '한지 벽과 나무 서까래', enHint: 'Hanji wall, timber beams'},
  'wall-dark': {ko: '다크 갤러리', en: 'Dark gallery', koHint: '짙은 벽과 황동 조명', enHint: 'Charcoal wall, brass lights'},
  'wall-dolsum': {ko: '돌숨 전시실', en: 'Dolsum gallery', koHint: '큰 액자와 현무암 전시대', enHint: 'One grand frame over a basalt stand'},
};

/** Where works may hang, as shares of the 16:9 room picture (clear of ceiling, floor, bench and objects). */
export const WALL_AREA: Record<WallTheme, {left: number; top: number; right: number; bottom: number}> = {
  'wall-classic': {left: .145, top: .17, right: .87, bottom: .74},
  'wall-white': {left: .15, top: .145, right: .875, bottom: .83},
  'wall-hanok': {left: .16, top: .185, right: .815, bottom: .825},
  'wall-dark': {left: .13, top: .13, right: .87, bottom: .775},
  // 돌숨: the paper inside the one grand frame (dolsum-exhibition-world.tsx hangs the rest beside it).
  'wall-dolsum': {left: .299, top: .1955, right: .701, bottom: .661},
};

/** Pictures live in Firebase Storage under one shared download token; nothing ships with the app. */
export function wallAssetUrl(name: string) {
  const override = process.env.NEXT_PUBLIC_WALL_EXHIBITION_ASSET_BASE;
  if (override) return `${override.replace(/\/$/, '')}/${name}.webp`;
  return `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${name}.webp`)}?alt=media&token=${storage.downloadToken}`;
}
const file = (theme: WallTheme) => theme.slice('wall-'.length);
export const wallRoomUrl = (theme: WallTheme) => wallAssetUrl(file(theme));
/** The room with works already hung, for cards and choosers. */
export const wallThemePreview = (theme: WallTheme) => wallAssetUrl(`${file(theme)}-card`);
