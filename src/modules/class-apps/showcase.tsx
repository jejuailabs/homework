'use client';
import {useEffect, useMemo, useState} from 'react';
import Link from 'next/link';
import {Search} from 'lucide-react';
import ShareButton from '@/modules/app-share/share';
import {CLASS_APPS, DESK_TOOLS, findApps, type ClassApp} from './catalog';
import {appPicture} from './art';
import BoardCard from './board-card';
import './styles.css';

const shareOf = (app: ClassApp) => ({title: app.name, path: app.student ?? app.href, to: app.student ? 'student' as const : 'teacher' as const});
const gated = [...CLASS_APPS, ...DESK_TOOLS].filter(app => app.status);

export default function ClassApps() {
  const [query, setQuery] = useState(''), [closed, setClosed] = useState<Set<string>>(() => new Set(gated.map(app => app.id))), [notes, setNotes] = useState<Record<string, string>>({}), [off, setOff] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController(), ask = (url: string) => fetch(url, {cache: 'no-store', signal: controller.signal}).then(response => response.ok ? response.json() : null).catch(() => null);
    for (const app of gated) void ask(app.status!).then(data => {if (!data?.available) return; setClosed(old => {const next = new Set(old); next.delete(app.id); return next;}); if (typeof data.note === 'string' && data.note) setNotes(old => ({...old, [app.id]: data.note}));});
    void ask('/api/tools/preferences').then(data => {if (Array.isArray(data?.disabled)) setOff(data.disabled);});
    return () => controller.abort();
  }, []);
  const open = (app: ClassApp) => !closed.has(app.id) && !off.includes(app.id);
  const apps = useMemo(() => findApps(CLASS_APPS, query), [query]).filter(open), desk = useMemo(() => findApps(DESK_TOOLS, query), [query]).filter(open);
  return <div className="ca-page">
    <header className="ca-top"><h1>교실 앱</h1><label><Search size={19} aria-hidden="true"/><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="앱 이름이나 하고 싶은 활동" aria-label="교실 앱 찾기"/></label></header>
    {!query.trim() && <BoardCard disabled={off}/>}
    {!!apps.length && <section aria-labelledby="ca-apps-title"><div className="ca-section"><h2 id="ca-apps-title">함께 만드는 앱</h2><span>만들고, 나눠 주고, 남겨요</span></div>
      <ul className="ca-grid">{apps.map(app => <li key={app.id}><Link href={app.href}><img src={appPicture(app.id)} alt="" width={640} height={480} loading="lazy"/><strong>{app.name}</strong><small className={notes[app.id] ? 'is-live' : ''}>{notes[app.id] || app.what}</small></Link><ShareButton target={shareOf(app)}/></li>)}</ul></section>}
    {!!desk.length && <section aria-labelledby="ca-desk-title"><div className="ca-section"><h2 id="ca-desk-title">수업 준비와 기록</h2><Link href="/teacher/tools/all">도구 전체 목록</Link></div>
      <ul className="ca-desk">{desk.map(app => <li key={app.id}><Link href={app.href}>{app.name}</Link><ShareButton target={shareOf(app)}/></li>)}</ul></section>}
    {!apps.length && !desk.length && <p className="ca-empty" role="status">&lsquo;{query.trim()}&rsquo;에 맞는 앱이 없어요. <button type="button" onClick={() => setQuery('')}>모두 보기</button></p>}
  </div>;
}
