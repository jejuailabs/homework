'use client';
import type {CSSProperties} from 'react';
import {ArrowRight, Landmark} from 'lucide-react';
import {HallThumb} from './exhibition-halls';
import {hallName, type HallKind} from '@/lib/exhibition-halls';
import {countHalls, monthDrawers, schoolYear} from '@/lib/hall-index';
import {hallAssetUrl} from '@/lib/stone-hall/assets';
import type {HallRoomRow} from './stone-hall';
import '@/styles/stone-hall.css';

/** Where things are on the two photographs of the drawer room, in percent of the picture. */
export const PLATE = {
  pc: {ratio: 16 / 9, frames: [[13.36, 14.55, 32.2, 46.15], ...[[14.5, 19.45], [40.0, 20.8]].flatMap(([y, h]) => [[48.45, y, 12.05, h], [62.95, y, 12.0, h], [77.4, y, 11.9, h]])], cols: [4.7, 20.65, 35.75, 50.05, 65.2, 80.45, 95.85], rows: [75.8, 84.55, 93.45], label: [5.9, 6.0]},
  m: {ratio: 9 / 16, frames: [[11.45, 12.6, 78.8, 23.65], [11.45, 40.35, 36.0, 14.9], [52.9, 40.35, 37.35, 14.9]], cols: [5.0, 35.2, 65.0, 95.0], rows: [65.0, 72.2, 79.6, 86.8, 93.9], label: [21, 4.5]},
};
export const box = ([left, top, width, height]: number[]): CSSProperties => ({left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`});

/** A hall's small picture. 포근한 미술실 shows its real room here; the children's screens keep its heart. */
export const HallPicture = ({kind}: {kind: HallKind}) => kind === 'cozy' ? <span className="ex-hall-thumb"><img src={hallAssetUrl('theme-cozy.webp')} alt="" loading="lazy"/></span> : <HallThumb kind={kind}/>;

/** 작품전시's one card: the drawer room itself with the newest rooms on its wall. It stands for every 전시관 the teacher has. */
export default function HallCover({rooms, today, onEnter}: {rooms: HallRoomRow[]; today: string; onEnter: () => void}) {
  const plate = PLATE.pc, halls = countHalls(rooms), pictures = rooms.filter(room => room.cover).slice(0, plate.frames.length);
  return <button type="button" className="sh-cover" onClick={onEnter} aria-label={`우리 전시관, 전시실 ${rooms.length}개. 서랍장으로 들어가기`}>
    <span className="sh-cover-view"><span className="sh-plate" style={{'--ratio': plate.ratio, '--label': `url("${hallAssetUrl('label.webp')}")`} as CSSProperties}>
      <img className="sh-plate-img" src={hallAssetUrl('main-pc.webp')} alt="" fetchPriority="high"/>
      {plate.frames.map((frame, i) => pictures[i] && <span key={pictures[i].id} className="sh-frame" style={box(frame)}><span className="sh-pic"><img src={pictures[i].cover!} alt="" decoding="async"/></span></span>)}
      {monthDrawers(rooms, schoolYear(today.slice(0, 7))).map((drawer, i) => {
        const c = i % 6, r = Math.floor(i / 6);
        return <span key={drawer.month} className={`sh-drawer${drawer.total ? '' : ' is-empty'}`} style={box([plate.cols[c], plate.rows[r], plate.cols[c + 1] - plate.cols[c], plate.rows[r + 1] - plate.rows[r]])}><span className="sh-label"><b>{drawer.label}</b></span></span>;
      })}
    </span></span>
    <span className="sh-cover-copy">
      <span className="sh-cover-title"><strong><Landmark size={20}/>우리 전시관</strong><small>전시실 {rooms.length}개{halls.length > 1 ? ` · 테마 ${halls.length}가지` : ''}</small></span>
      <span className="sh-cover-halls">{halls.map(hall => <span key={hall.kind}><HallPicture kind={hall.kind}/><b>{hallName(hall.kind, 'ko')}</b> <i>{hall.count}</i></span>)}</span>
      <span className="sh-cover-go">서랍장으로 들어가기<ArrowRight size={17}/></span>
    </span>
  </button>;
}
