'use client';
import {preparePhoto} from '@/modules/my-space/photo';
import {sendUpload, type UploadTransfer} from '@/lib/upload-transfer';
import type {ReadingBook} from './types';

export class ReadingError extends Error {constructor(message: string, public code = '') {super(message);}}
export async function call<T>(path: string, init?: {method?: string; body?: object}): Promise<T> {
  const response = await fetch(`/api/reading/${path}`, {cache: 'no-store', method: init?.method ?? (init?.body ? 'POST' : 'GET'), ...(init?.body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(init.body)} : {})});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ReadingError(data.error || '잠시 후 다시 시도해 주세요.', data.code || '');
  return data as T;
}
/** The photo is shrunk in the browser and goes straight to Storage; the server only checks it arrived. */
export async function uploadCover(bookId: string, file: File, kind: 'photo' | 'drawing', onProgress: (value: number) => void): Promise<ReadingBook> {
  const blob = await preparePhoto(file);
  if (blob.size > 1_500_000) throw new ReadingError('사진이 너무 커요. 다른 사진을 골라 주세요.');
  const transfer = await call<UploadTransfer & {uploadId: string}>(`books/${bookId}/cover`, {body: {contentType: 'image/jpeg', size: blob.size, kind}});
  await sendUpload(transfer, new File([blob], 'cover.jpg', {type: 'image/jpeg'}), onProgress);
  return (await call<{book: ReadingBook}>(`books/${bookId}/cover/confirm`, {body: {uploadId: transfer.uploadId}})).book;
}
export const KIND_LABELS = {summary: '요약', feeling: '느낀 점', explain: '설명해 보기', imagine: '상상', question: '궁금한 점'} as const;
export const KIND_HINTS = {summary: '읽은 부분을 짧게 정리해요', feeling: '읽으면서 든 마음을 적어요', explain: '친구에게 설명하듯 써요', imagine: '내가 주인공이라면? 다음엔?', question: '궁금한 점을 남겨 둬요'} as const;
export const STATUS_LABELS = {reading: '읽는 중', done: '다 읽음', paused: '쉬는 중'} as const;
export function daysBetween(from: string, to: string) {return Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);}
export function shortDate(value: string) {const [, m, d] = value.split('-'); return `${Number(m)}월 ${Number(d)}일`;}
export function pages(from: number | null, to: number | null) {return from ? `${from}${to && to !== from ? `~${to}` : ''}쪽` : '';}
/** A stable soft colour for books without a cover. */
export function spineColor(title: string) {
  const palette = ['#f6c667', '#8fc7a4', '#86b6e8', '#f19c9c', '#b9a3e3', '#f3a86b', '#7fcfcf'];
  let sum = 0; for (const char of title) sum = (sum * 31 + char.charCodeAt(0)) >>> 0;
  return palette[sum % palette.length];
}
