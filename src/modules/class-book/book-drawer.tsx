'use client';
import Link from 'next/link';
import {useEffect, useState} from 'react';
import {BookOpen} from 'lucide-react';
import {hallAssetUrl} from '@/lib/stone-hall/assets';
import type {DrawerLook} from './types';
import './drawer.css';

type Row = {id: string; name: string; drawer: number};
const API = '/api/class-books';
/** 문집 서랍 under the monthly cabinet on 작품전시: what was set aside for the book, one press away from it. */
export default function BookDrawer() {
  const [rows, setRows] = useState<Row[]>([]), [classId, setClassId] = useState(''), [look, setLook] = useState<DrawerLook | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(API, {cache: 'no-store'}).then(async r => {if (!r.ok) return; const {classes} = await r.json() as {classes: Row[]}; if (!alive) return; setRows(classes); setClassId((classes.find(c => c.drawer) ?? classes[0])?.id ?? '');}).catch(() => {});
    return () => {alive = false;};
  }, []);
  const row = rows.find(r => r.id === classId);
  useEffect(() => {
    setLook(null);
    if (!row?.drawer) return;
    let alive = true;
    fetch(`${API}/${encodeURIComponent(row.id)}/drawer?look=1`, {cache: 'no-store'}).then(async r => {if (r.ok && alive) setLook(await r.json());}).catch(() => {});
    return () => {alive = false;};
  }, [row]);
  if (!row) return null;
  const count = look?.count ?? row.drawer, href = `/teacher/books?class=${encodeURIComponent(row.id)}`;
  return <section className="cbd" aria-label="문집 서랍">
    <Link className="cbd-front" href={href} aria-label={`문집 서랍 열기, 작품 ${count}점`}><img src={hallAssetUrl('drawer-pc.webp')} alt="" loading="lazy"/><span><b>문집 서랍</b>{count > 0 && <i>{count.toLocaleString()}점</i>}</span></Link>
    <div className="cbd-in">
      <header><h2>{count ? '문집에 넣을 작품을 모으고 있어요' : '문집에 넣고 싶은 작품을 모아 두세요'}</h2>
        {rows.length > 1 && <select aria-label="학급" value={classId} onChange={e => setClassId(e.target.value)}>{rows.map(r => <option key={r.id} value={r.id}>{r.name}{r.drawer ? ` (${r.drawer})` : ''}</option>)}</select>}</header>
      {count ? <div className="cbd-last" aria-hidden="true">{look ? look.latest.map(v => v.thumb && <img key={v.key} src={v.thumb} alt="" loading="lazy"/>) : null}{look && count > look.latest.length && <span>+{(count - look.latest.length).toLocaleString()}</span>}</div>
        : <p>지금 바로 전시실 작품으로 문집을 만들 수 있어요. 골라서 만들고 싶으면 전시실이나 작품에서 <b>문집에 담기</b>를 누르거나, 숙제를 전시실로 보낼 때 함께 담을 수 있어요. 작품은 전시실에 그대로 있어요.</p>}
      <div className="cbd-go"><Link className="is-main" href={href}><BookOpen size={18}/>{count ? '담은 작품으로 문집 만들기' : '문집 만들기'}</Link>{count > 0 && <Link href={href + '&all=1'}>전시실에서 고르기</Link>}</div>
    </div>
  </section>;
}
