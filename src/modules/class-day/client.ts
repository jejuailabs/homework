'use client';

/** Browser side of /api/class-day. Saves are tracked so a new day is never read, and nothing is printed, before they land. */
export class DayCallError extends Error {constructor(message: string, public code: string, public current?: string) {super(message);}}
export async function dayCall<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(`/api/class-day${path}`, {cache: 'no-store', method: body ? 'POST' : 'GET', ...(body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), keepalive: true} : {})}).catch(() => {throw new DayCallError('인터넷 연결을 확인해 주세요.', 'NETWORK');});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new DayCallError(data.error || '처리하지 못했어요.', data.code || 'FAILED', data.current);
  return data as T;
}
const saving = new Set<Promise<unknown>>();
export function track<T>(work: Promise<T>): Promise<T> {
  const settled = work.catch(() => {});
  saving.add(settled); void settled.finally(() => saving.delete(settled));
  return work;
}
export async function savesDone() {while (saving.size) await Promise.all([...saving]);}
