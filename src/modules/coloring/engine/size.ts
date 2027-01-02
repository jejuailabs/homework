/** 도안의 두 모양. 칸 지도(MAP)는 칠하는 자리의 눈금이고, 선 그림(LINE)은 그보다 촘촘하다. 크기를 바꾸면 저장된 그림의 자리가 어긋난다. */
export type Shape = 'wide' | 'tall';
export type Size = {w: number; h: number};
export const MAP: Record<Shape, Size> = {wide: {w: 1080, h: 720}, tall: {w: 720, h: 1080}};
export const LINE: Record<Shape, Size> = {wide: {w: 1536, h: 1024}, tall: {w: 1024, h: 1536}};
export const shapeOf = (value: unknown): Shape => value === 'tall' ? 'tall' : 'wide';
