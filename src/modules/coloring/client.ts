import {decodeShot, type Shot} from './engine/shot';

/** 컬러링 화면이 서버와 나누는 말. */
export class ColoringFault extends Error {constructor(text: string, readonly code: string, readonly status: number) {super(text);}}
export async function coloringApi<T>(path: string, method = 'GET', value?: unknown, signal?: AbortSignal, keepalive = false): Promise<T> {
  let response: Response;
  try {response = await fetch(`/api/coloring/${path}`, {method, signal, keepalive, cache: 'no-store', ...(value === undefined ? {} : {headers: {'content-type': 'application/json'}, body: JSON.stringify(value)})});}
  catch (cause) {if (signal?.aborted) throw cause; throw new ColoringFault('인터넷 연결을 확인해 주세요.', 'OFFLINE', 0);}
  const data = await response.json().catch(() => ({})) as T & {error?: string; code?: string};
  if (!response.ok) throw new ColoringFault(data.error || '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', data.code ?? '', response.status);
  return data;
}
export const said = (cause: unknown) => cause instanceof Error ? cause.message : '처리하지 못했어요.';
/** 그림을 저장소로 바로 보낸다. 우리 서버는 주소만 안다. */
export async function putImage(url: string, blob: Blob) {
  const response = await fetch(url, {method: 'PUT', headers: {'Content-Type': 'image/jpeg'}, body: blob}).catch(() => null);
  if (!response?.ok) throw new ColoringFault('그림을 올리지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', 'UPLOAD', response?.status ?? 0);
}
const jpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob>((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new ColoringFault('사진을 읽지 못했어요.', 'IMAGE', 0)), 'image/jpeg', quality));
export const shotToJpeg = (shot: Shot) => jpeg(decodeShot(shot), .9);

/** 고른 사진을 도안 비율(가로 3:2, 세로 2:3)로 가운데를 잘라 줄인다. 새로 그리는 것이라 사진 속 위치 정보는 남지 않는다. */
export async function photoForSheet(file: File): Promise<{blob: Blob; shape: 'wide' | 'tall'}> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = url;
    await image.decode().catch(() => {throw new ColoringFault('이 사진은 열 수 없어요. JPG나 PNG 사진으로 올려 주세요.', 'IMAGE', 0);});
    const {naturalWidth: w, naturalHeight: h} = image, shape = h > w ? 'tall' as const : 'wide' as const, ratio = shape === 'tall' ? 2 / 3 : 3 / 2;
    if (Math.min(w, h) < 300) throw new ColoringFault('사진이 너무 작아요. 더 큰 사진으로 올려 주세요.', 'SMALL', 0);
    const cut = w / h > ratio ? {w: h * ratio, h} : {w, h: w / ratio}, long = Math.min(2048, Math.max(cut.w, cut.h)), size = ratio > 1 ? {w: long, h: long / ratio} : {w: long * ratio, h: long};
    const canvas = Object.assign(document.createElement('canvas'), {width: Math.round(size.w), height: Math.round(size.h)}), pen = canvas.getContext('2d')!;
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, (w - cut.w) / 2, (h - cut.h) / 2, cut.w, cut.h, 0, 0, canvas.width, canvas.height);
    return {blob: await jpeg(canvas, .88), shape};
  } finally {URL.revokeObjectURL(url);}
}
