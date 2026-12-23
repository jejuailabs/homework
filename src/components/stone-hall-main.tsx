'use client';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import dynamic from 'next/dynamic';
import {LoaderCircle, RefreshCw} from 'lucide-react';
import {artworkToday} from '@/lib/exhibition-metadata';
import type {ArchiveFilter, ArchiveRow} from '@/lib/exhibition-tags';
import {coverBatches, writeHallQuery} from '@/lib/hall-index';
import {hallName} from '@/lib/exhibition-halls';
import HallCover from './hall-cover';
import {hallAssetUrl} from '@/lib/stone-hall/assets';

const StoneHall = dynamic(() => import('./stone-hall'), {ssr: false});
const COVERS_FRESH = 20 * 60_000;

/**
 * Every 전시실 of the teacher from the archive, with the room thumbnails fetched only when a wall, drawer or list
 * is about to show them. A cover is undefined while unknown and null when the room has none.
 */
function useHallRooms(active: boolean) {
  const [rows, setRows] = useState<ArchiveRow[] | null>(null), [covers, setCovers] = useState<Record<string, string | null>>({}), [error, setError] = useState(false);
  const asked = useRef(new Set<string>()), counts = useRef(new Map<string, number>()), since = useRef(0), alive = useRef(true);
  useEffect(() => {alive.current = true; return () => {alive.current = false;};}, []);
  const load = useCallback(async () => {
    setError(false);
    try {
      const response = await fetch('/api/exhibitions/archive', {cache: 'no-store'});
      if (!response.ok) throw new Error(String(response.status));
      const next = ((await response.json()) as {rows: ArchiveRow[]}).rows;
      if (!alive.current) return;
      // Picture addresses run out after a while, and a room that gained or lost works may have another first picture.
      const old = Date.now() - since.current > COVERS_FRESH, stale = new Set(next.filter(row => old || counts.current.get(row.id) !== row.approvedCount).map(row => row.id));
      if (old) {asked.current.clear(); since.current = Date.now();} else stale.forEach(id => asked.current.delete(id));
      counts.current = new Map(next.map(row => [row.id, row.approvedCount]));
      setCovers(now => Object.fromEntries(Object.entries(now).filter(([id]) => !stale.has(id))));
      setRows(next);
    } catch {if (alive.current) setError(true);}
  }, []);
  useEffect(() => {if (active) void load();}, [active, load]);
  const need = useCallback((ids: string[]) => {
    const fresh = [...new Set(ids)].filter(id => !asked.current.has(id));
    fresh.forEach(id => asked.current.add(id));
    for (const batch of coverBatches(fresh)) void fetch(`/api/exhibitions/covers?ids=${batch.join(',')}`, {cache: 'no-store'})
      .then(async response => response.ok ? ((await response.json()) as {covers?: Record<string, string>}).covers ?? {} : {}).catch(() => ({} as Record<string, string>))
      .then(found => {if (alive.current) setCovers(now => ({...now, ...Object.fromEntries(batch.map(id => [id, found[id] ?? null]))}));});
  }, []);
  const rooms = useMemo(() => rows?.map(row => ({...row, cover: covers[row.id]})) ?? null, [rows, covers]);
  return {rooms, need, error, load};
}

type Props = {screen: 'cover' | 'drawers' | null; onEnter: () => void; onLeave: () => void; classes: {id: string; name: string}[]; startRoom: string | null; onOpen: (id: string) => void; onHome: () => void; onManage: () => void; onCreate: () => void};
/** The teacher's 작품전시: one card for all their halls, and behind it the monthly drawers over every room they own. */
export default function StoneHallMain({screen, onEnter, onLeave, classes, startRoom, onOpen, onHome, onManage, onCreate}: Props) {
  const {rooms, need, error, load} = useHallRooms(!!screen);
  const askBerry = useCallback((text: string, conditions: ArchiveFilter) => {
    const {q, tags, from, to, classId, source, hall} = conditions, params = new URLSearchParams(writeHallQuery({q, tags, from, to, classId, source}));
    params.delete('view');
    const ask = text || [params.toString(), hall ? `전시관=${hallName(hall, 'ko')}` : ''].filter(Boolean).join('&');
    const detail = ask ? {label: '전시실 찾기', prompt: text ? `전시 보관함에서 찾아줘: ${text}` : `전시 보관함에서 이 조건으로 찾아줘: ${decodeURIComponent(ask)}`, needs: ['classroom:read']} : null;
    window.dispatchEvent(detail ? new CustomEvent('berry:ask', {detail}) : new CustomEvent('berry:open', {detail: {topic: '작품전시'}}));
  }, []);
  // The card shows the newest rooms' pictures; a few more are asked for because some rooms are still empty.
  const newest = screen === 'cover' ? rooms?.slice(0, 12).map(room => room.id).join(',') : '';
  useEffect(() => {if (newest) need(newest.split(','));}, [newest, need]);
  if (!screen) return null;
  if (!rooms) return <div className="ex-loading" role="status">{error ? <><p role="alert">전시실을 불러오지 못했어요.</p><button type="button" className="ex-button" onClick={() => void load()}><RefreshCw size={16}/>다시 불러오기</button><button type="button" className="ex-button" onClick={onManage}>관리 화면으로</button></> : <><LoaderCircle className="spin" size={24}/><p>전시실을 정리하고 있어요</p></>}</div>;
  if (screen === 'cover') return <HallCover rooms={rooms} today={artworkToday()} onEnter={onEnter}/>;
  return <StoneHall onLeave={onLeave} rooms={rooms} classes={classes} today={artworkToday()} assetUrl={hallAssetUrl} startRoom={startRoom} onNeed={need} onOpen={onOpen} onHome={onHome} onManage={onManage} onCreate={onCreate} onBerry={askBerry}/>;
}
