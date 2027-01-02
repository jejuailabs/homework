/**
 * 전시관(hall) → 전시실(room). 돌담, space and ocean: each theme is its own hall.
 * Classic: the four colour themes (cozy/forest/sky/ocean) are one hall, 포근한 미술실; the colour is just the room's look,
 * switched with one button in the room settings as before. Rooms are grouped from their saved theme, never rewritten.
 */
import type {Exhibition, ExhibitionTheme} from './exhibition-types';

export const HALL_KINDS = ['stone', 'wall-classic', 'wall-white', 'wall-hanok', 'wall-dark', 'wall-dolsum', 'cozy', 'forest', 'sky', 'ocean', 'earth', 'moon', 'saturn', 'coral', 'kelp', 'abyss', 'lagoon'] as const satisfies readonly ExhibitionTheme[];
export type HallKind = typeof HALL_KINDS[number];
/** Where a new exhibition opens unless the teacher picks another hall. Rooms saved without a theme stay cozy. */
export const DEFAULT_HALL: HallKind = 'stone';
export const isHallKind = (value: unknown): value is HallKind => HALL_KINDS.includes(value as HallKind);
/** Which 3D family a theme belongs to (classic rooms, the stone museum, the space museum, the underwater museum). */
export const hallFamily = (kind: HallKind): 'classic' | 'stone' | 'space' | 'ocean' => kind === 'stone' || kind.startsWith('wall-') ? 'stone' : ['earth', 'moon', 'saturn'].includes(kind) ? 'space' : ['coral', 'kelp', 'abyss', 'lagoon'].includes(kind) ? 'ocean' : 'classic';
/** A room's hall: every classic colour (and rooms saved before themes existed) is the one 포근한 미술실 hall. */
export const hallOf = (theme: ExhibitionTheme | undefined): HallKind => {const kind = isHallKind(theme) ? theme : 'cozy'; const family = hallFamily(kind); return family === 'classic' ? 'cozy' : family === 'stone' ? 'stone' : kind;};
/** Only these are halls; forest/sky/ocean are looks inside 포근한 미술실, and wall-* are one-wall rooms inside 돌담 너머 미술관. */
export const isHallId = (kind: HallKind) => hallOf(kind) === kind;
export const HALL_TEXT: Record<HallKind, {ko: string; en: string}> = {
  stone: {ko: '돌담 너머 미술관', en: 'Beyond the Stone Wall'},
  'wall-classic': {ko: '클래식 미술관', en: 'Classic museum'}, 'wall-white': {ko: '화이트 갤러리', en: 'White gallery'}, 'wall-hanok': {ko: '한옥 갤러리', en: 'Hanok gallery'}, 'wall-dark': {ko: '다크 갤러리', en: 'Dark gallery'}, 'wall-dolsum': {ko: '돌숨 전시실', en: 'Dolsum gallery'},
  cozy: {ko: '포근한 미술실', en: 'Cozy art room'}, forest: {ko: '초록 숲', en: 'Green forest'}, sky: {ko: '구름 하늘', en: 'Cloudy sky'}, ocean: {ko: '반짝 바다', en: 'Sparkling ocean'},
  earth: {ko: '지구 궤도 관측실', en: 'Earth orbit'}, moon: {ko: '달 분화구 미술관', en: 'Lunar crater'}, saturn: {ko: '토성 고리 회랑', en: 'Saturn ring'},
  coral: {ko: '산호 아치관', en: 'Coral arch gallery'}, kelp: {ko: '켈프 회랑관', en: 'Kelp corridor'}, abyss: {ko: '심해 블루아이관', en: 'Deep-sea blue eye'}, lagoon: {ko: '화이트 라군관', en: 'White lagoon'},
};
export const hallName = (kind: HallKind, locale: string) => HALL_TEXT[kind][locale === 'en' ? 'en' : 'ko'];
/** The 전시관 record a teacher keeps until they delete it; rooms never depend on it. ("theme" ids never clash with the earlier family records.) */
export const hallRecordId = (ownerUid: string, kind: HallKind) => `${ownerUid}__theme_${kind}`;

/** Sticker art shown on classic room thumbnails (one per colour theme). */
export const CLASSIC_STICKER: Record<string, string> = {
  cozy: '/exhibition-world/v1/gallery/g14-cozy-heart.webp', forest: '/exhibition-world/v1/gallery/g14-forest-leaf.webp',
  sky: '/exhibition-world/v1/gallery/g14-sky-rainbow.webp', ocean: '/exhibition-world/v1/gallery/g14-ocean-fish.webp',
};

export type HallSummary = {kind: HallKind; count: number; latestAt: string; rooms: Exhibition[]; saved: boolean};
/** Groups loaded rooms into halls (newest room first in each), keeping saved halls that have no rooms yet. */
export function summarizeHalls(rooms: Exhibition[], saved: HallKind[] = []): HallSummary[] {
  const halls = new Map<HallKind, HallSummary>();
  for (const kind of saved) halls.set(kind, {kind, count: 0, latestAt: '', rooms: [], saved: true});
  for (const room of [...rooms].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const kind = hallOf(room.theme), hall = halls.get(kind) || {kind, count: 0, latestAt: '', rooms: [], saved: false};
    hall.count++; hall.rooms.push(room); if (!hall.latestAt) hall.latestAt = room.createdAt;
    halls.set(kind, hall);
  }
  return HALL_KINDS.map(kind => halls.get(kind)).filter((hall): hall is HallSummary => !!hall);
}
/** The hall holding the newest room gets the LATEST mark. */
export const latestHall = (halls: HallSummary[]) => halls.reduce<HallSummary | null>((best, hall) => hall.latestAt && (!best || hall.latestAt > best.latestAt) ? hall : best, null)?.kind ?? null;
