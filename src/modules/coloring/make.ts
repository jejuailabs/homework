import 'server-only';
import {deflateSync} from 'node:zlib';
import sharp from 'sharp';
import {cutRegions, mapBytes, toMap, toPaper} from './cut';
import {flatten, type Level} from './flat';
import {LINE, MAP, type Shape} from './engine/size';
import {cutFor} from './policy';

/** 도안 한 장의 세 파일: 선(다섯 단계 밝기), 칸 지도(압축), 목록에 놓는 작은 그림. */
export type Made = {line: Buffer; map: Buffer; small: Buffer; cells: number};
const open = (bytes: Uint8Array) => sharp(bytes, {limitInputPixels: 80_000_000, animated: false}).rotate().flatten({background: '#fff'});

/** 사진을 선 그림과 같은 비율로 가운데를 잘라, AI에게 보낼 JPEG로 만든다. 찍은 자리 같은 사진 속 정보는 남지 않는다. */
export const photoForAi = (bytes: Uint8Array, shape: Shape) => open(bytes).resize(LINE[shape].w, LINE[shape].h, {fit: 'cover'}).jpeg({quality: 88}).toBuffer();

async function pack(paper: Float32Array, label: Int32Array, shape: Shape): Promise<Made> {
  const {w, h} = LINE[shape], steps = Buffer.alloc(paper.length), soft = Buffer.alloc(paper.length), small = shape === 'tall' ? [480, 720] : [720, 480];
  for (let i = 0; i < paper.length; i++) {steps[i] = Math.round(Math.round(paper[i] * 4) / 4 * 255); soft[i] = Math.round(255 * paper[i] ** 1.25);}
  const {ids, count} = toMap(label, LINE[shape], MAP[shape]), raw = {raw: {width: w, height: h, channels: 1 as const}};
  const [line, thumb] = await Promise.all([sharp(steps, raw).webp({lossless: true, effort: 4}).toBuffer(), sharp(soft, raw).resize(small[0], small[1]).webp({quality: 82}).toBuffer()]);
  return {line, map: deflateSync(mapBytes(ids, MAP[shape].w), {level: 9}), small: thumb, cells: count};
}
/** 선생님이 이미 가진 사진(베리에게 붙인 파일)을 화면에서 올린 사진과 같은 모양으로 맞춘다. 열 수 없거나 너무 작으면 null. */
export async function sheetPhoto(bytes: Uint8Array): Promise<{shape: Shape; jpeg: Buffer} | null> {
  const meta = await open(bytes).metadata().catch(() => null), turned = (meta?.orientation ?? 1) >= 5, w = turned ? meta?.height : meta?.width, h = turned ? meta?.width : meta?.height;
  if (!w || !h || Math.min(w, h) < 300) return null;
  const shape: Shape = h > w ? 'tall' : 'wide', ratio = shape === 'tall' ? 2 / 3 : 3 / 2, long = Math.round(Math.min(2048, Math.max(Math.min(w, h * ratio), Math.min(h, w / ratio))));
  const jpeg = await open(bytes).resize(shape === 'tall' ? {width: Math.round(long * ratio), height: long, fit: 'cover'} : {width: long, height: Math.round(long / ratio), fit: 'cover'}).jpeg({quality: 88}).toBuffer().catch(() => null);
  return jpeg && {shape, jpeg};
}
/** AI가 그린 선 그림 → 도안. */
export async function fromLines(bytes: Uint8Array, shape: Shape, level: Level): Promise<Made> {
  const {w, h} = LINE[shape], grey = await open(bytes).resize(w, h, {fit: 'cover'}).greyscale().raw().toBuffer(), paper = toPaper(grey);
  return pack(paper, await cutRegions(paper, w, h, cutFor[level]), shape);
}
/** 사진 → 빠른 색칠판. 사진이 우리 서버 밖으로 나가지 않는다. */
export async function fromPhoto(bytes: Uint8Array, shape: Shape, level: Level): Promise<Made> {
  const w = LINE[shape].w / 2, h = LINE[shape].h / 2, rgb = await open(bytes).resize(w, h, {fit: 'cover'}).toColourspace('srgb').removeAlpha().raw().toBuffer(), made = await flatten(rgb, w, h, level);
  return pack(made.paper, made.label, shape);
}
/** 완성한 그림이 도안과 같은 모양인지 보고, 목록에 놓을 작은 그림을 만든다. */
export async function workThumb(bytes: Uint8Array, shape: Shape) {
  const image = sharp(bytes, {limitInputPixels: 30_000_000, animated: false}), {format, width, height} = await image.metadata();
  if (format !== 'jpeg' || !width || !height || Math.abs(width / height - MAP[shape].w / MAP[shape].h) > .02) return null;
  return image.resize({width: 640, height: 640, fit: 'inside'}).webp({quality: 82}).toBuffer();
}
