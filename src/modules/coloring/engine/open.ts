import {readMap, survey, type Survey} from './regions';
import {MAP, type Shape} from './size';

/** 도안 한 장을 푸는 무거운 일. 일꾼(worker.ts)이 하므로 그동안에도 화면이 움직인다. */
export type Ready = {line: ImageBitmap; known: Survey};
/** `line`과 `map`은 저장소 주소, `backup`은 거기서 못 받을 때 우리 서버가 대신 건네주는 주소의 앞부분이다. */
export type Job = {line: string; map: string; backup: string; shape: Shape};

async function load(url: string, backup: string) {
  const first = await fetch(url).catch(() => null);
  if (first?.ok) return first.blob();
  const second = await fetch(backup);
  if (!second.ok) throw new Error(`file ${second.status}`);
  return second.blob();
}
/** 선 그림을 칸 지도의 크기로 줄여 밝기만 읽는다 */
function small(line: ImageBitmap, shape: Shape) {
  const {w, h} = MAP[shape], canvas = typeof document === 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), {width: w, height: h});
  const pen = canvas.getContext('2d', {willReadFrequently: true}) as OffscreenCanvasRenderingContext2D | null;
  if (!pen) throw new Error('2d');
  pen.imageSmoothingQuality = 'high'; pen.drawImage(line, 0, 0, w, h);
  const {data} = pen.getImageData(0, 0, w, h);
  return Uint8Array.from({length: w * h}, (_, i) => data[i * 4]);
}
export async function openSheet({line, map, backup, shape}: Job): Promise<Ready> {
  const [bitmap, ids] = await Promise.all([load(line, `${backup}/line`).then(createImageBitmap), load(map, `${backup}/map`).then(file => readMap(file, shape))]);
  return {line: bitmap, known: survey(ids, small(bitmap, shape), shape)};
}
/** 베끼지 않고 통째로 넘길 것들 */
export const cargo = ({line, known}: Ready): Transferable[] => [line, known.ids.buffer as ArrayBuffer, known.box.buffer as ArrayBuffer, known.rim.buffer as ArrayBuffer];
