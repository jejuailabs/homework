'use client';
import type {CSSProperties} from 'react';
import {HallThumb} from './exhibition-halls';
import type {HallKind} from '@/lib/exhibition-halls';
import {hallAssetUrl} from '@/lib/stone-hall/assets';

/** Where things are on the two photographs of the drawer room, in percent of the picture. */
export const PLATE = {
  pc: {ratio: 16 / 9, frames: [[13.36, 14.55, 32.2, 46.15], ...[[14.5, 19.45], [40.0, 20.8]].flatMap(([y, h]) => [[48.45, y, 12.05, h], [62.95, y, 12.0, h], [77.4, y, 11.9, h]])], cols: [4.7, 20.65, 35.75, 50.05, 65.2, 80.45, 95.85], rows: [75.8, 84.55, 93.45], label: [5.9, 6.0]},
  m: {ratio: 9 / 16, frames: [[11.45, 12.6, 78.8, 23.65], [11.45, 40.35, 36.0, 14.9], [52.9, 40.35, 37.35, 14.9]], cols: [5.0, 35.2, 65.0, 95.0], rows: [65.0, 72.2, 79.6, 86.8, 93.9], label: [21, 4.5]},
};
export const box = ([left, top, width, height]: number[]): CSSProperties => ({left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`});

/** A hall's small picture. 포근한 미술실 shows its real room here; the children's screens keep its heart. */
export const HallPicture = ({kind}: {kind: HallKind}) => kind === 'cozy' ? <span className="ex-hall-thumb"><img src={hallAssetUrl('theme-cozy.webp')} alt="" loading="lazy"/></span> : <HallThumb kind={kind}/>;
