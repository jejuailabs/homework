/** 그래픽 장치에서 뽑아낸 그림. 아래 줄부터 담겨 있어 뒤집어 읽는다. */
export type Shot = {pixels: Uint8Array<ArrayBuffer>; width: number; height: number};
export function decodeShot({pixels, width, height}: Shot): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), {width, height}), image = new ImageData(width, height), row = width * 4;
  for (let y = 0; y < height; y++) image.data.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
}
