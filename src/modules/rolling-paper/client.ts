'use client';

export async function paperApi<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET', data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/rolling-paper/${path}`, {method, cache: 'no-store', signal, headers: {'Content-Type': 'application/json'}, ...(data ? {body: JSON.stringify(data)} : {})});
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error || '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  return value as T;
}
export const message = (error: unknown) => error instanceof Error ? error.message : '처리하지 못했어요.';
export const FONT_NAMES = ['동글', '펜글씨', '멜로디', '이야기', '감자꽃', '연성'];
