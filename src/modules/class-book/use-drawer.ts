'use client';
import {useCallback, useEffect, useState} from 'react';

/** The 문집 서랍 of one class, shared by every button on the page so they always agree. */
type Shelf = {works: Set<string> | null; closed: boolean; listeners: Set<() => void>};
const shelves = new Map<string, Shelf>();
const shelfOf = (classId: string) => {let s = shelves.get(classId); if (!s) shelves.set(classId, s = {works: null, closed: false, listeners: new Set()}); return s;};
const tell = (s: Shelf) => s.listeners.forEach(run => run());
const urlOf = (classId: string) => `/api/class-books/${encodeURIComponent(classId)}/drawer`;

export async function changeDrawer(classId: string, change: {add?: string[]; remove?: string[]}): Promise<Set<string>> {
  const response = await fetch(urlOf(classId), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(change)}), data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '잠시 후 다시 시도해 주세요.');
  const s = shelfOf(classId); s.works = new Set(data.works as string[]); tell(s);
  return s.works;
}
export function useDrawer(classId: string) {
  const [, draw] = useState(0), shelf = shelfOf(classId);
  useEffect(() => {
    if (!classId) return;
    const s = shelfOf(classId), run = () => draw(n => n + 1), first = !s.listeners.size;
    s.listeners.add(run);
    // Asked again whenever a page with these buttons opens: the drawer may have been changed elsewhere.
    if (first) fetch(urlOf(classId), {cache: 'no-store'}).then(async r => {if (r.status === 404) s.closed = true; else if (r.ok) {s.works = new Set((await r.json()).works as string[]); s.closed = false;} tell(s);}).catch(() => {});
    return () => {s.listeners.delete(run);};
  }, [classId]);
  return {works: shelf.works, closed: shelf.closed, change: useCallback((change: {add?: string[]; remove?: string[]}) => changeDrawer(classId, change), [classId])};
}
