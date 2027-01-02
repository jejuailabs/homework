import {WATER, paints} from './paints';
import {MAP, type Shape} from './size';

/** 물감 한 방울. 자리는 칸 지도의 눈금이다. 그림을 통째로 두지 않고 방울만 적어 두면 다시 칠하듯 되살아난다. */
export type Drop = {paint: number; x: number; y: number};
/** 방울 하나가 다섯 글자(물감 하나, 자리 넷). */
export const DROP_LIMIT = 12_000;
export const TEXT_LIMIT = DROP_LIMIT * 5;

export const pack = (drops: readonly Drop[], shape: Shape) => drops.map(({paint, x, y}) => paint.toString(36) + (y * MAP[shape].w + x).toString(36).padStart(4, '0')).join('');
export function unpack(text: string, shape: Shape): Drop[] {
  const {w, h} = MAP[shape];
  return (text.match(/.{5}/g) ?? []).flatMap(five => {
    const paint = parseInt(five[0], 36), at = parseInt(five.slice(1), 36);
    return Number.isNaN(at) || at >= w * h || !(paint === WATER || paint < paints.length) ? [] : [{paint, x: at % w, y: Math.floor(at / w)}];
  });
}
/** 서버에 적기 전 확인: 다섯 글자씩, 아는 물감, 도안 안의 자리. */
export function validDrops(text: unknown, shape: Shape): text is string {
  return typeof text === 'string' && text.length <= TEXT_LIMIT && text.length % 5 === 0 && /^[0-9a-z]*$/.test(text) && unpack(text, shape).length === text.length / 5;
}
/** 물로 씻은 칸의 지난 방울과, 한 칸에 겹겹이 쌓인 오래된 방울을 덜어 낸다. 보이는 그림은 거의 그대로다. */
export function compact(drops: readonly Drop[], cellOf: (x: number, y: number) => number, keep = 4): Drop[] {
  const count = new Map<number, number>(), washed = new Set<number>(), out: Drop[] = [];
  for (let i = drops.length - 1; i >= 0; i--) {
    const drop = drops[i], cell = cellOf(drop.x, drop.y);
    if (washed.has(cell)) continue;
    if (drop.paint === WATER) {washed.add(cell); continue;}
    const seen = count.get(cell) ?? 0;
    if (seen >= keep) continue;
    count.set(cell, seen + 1); out.push(drop);
  }
  return out.reverse();
}
