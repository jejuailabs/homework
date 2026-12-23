'use client';
import Link from 'next/link';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, Check, LoaderCircle, ScanLine, Undo2, WandSparkles} from 'lucide-react';
import {APPLY_BATCH, RESTORE_BATCH, SCAN_BATCH, changes, pickedAtFirst, type Outcome, type Recipe, type Scanned, type TidyList, type TidyRow} from './policy';
import TidyEditor from './editor';
import '../class-book/styles.css';
import './styles.css';

const API = '/api/photo-tidy', PAGE = 48;
type Tab = 'fix' | 'check' | 'plain' | 'done';
const TABS: [Tab, string, string][] = [
  ['fix', '다듬을 사진', '종이를 찾았거나 뿌연 사진이에요. 고른 사진만 바뀌어요.'],
  ['check', '확인 필요', '종이 끝이 뚜렷하지 않아요. 괜찮으면 고르고, 아니면 사진을 눌러 모서리를 맞춰 주세요.'],
  ['plain', '그대로 둘 사진', '바꿀 곳이 없어 보여요. 누운 사진은 눌러서 돌려 주세요.'],
  ['done', '다듬은 사진', '원래 사진은 그대로 보관돼 있어서 언제든 되돌릴 수 있어요.'],
];
async function call<T>(url: string, value?: unknown): Promise<T> {
  const response = await fetch(url, {cache: 'no-store', ...(value ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)} : {})}), data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '잠시 후 다시 시도해 주세요.');
  return data;
}
const parts = <T,>(list: T[], size: number) => Array.from({length: Math.ceil(list.length / size)}, (_, i) => list.slice(i * size, i * size + size));

export default function PhotoTidyScreen({start = ''}: {start?: string}) {
  const [classes, setClasses] = useState<{id: string; name: string}[] | null>(null), [classId, setClassId] = useState(''), [list, setList] = useState<TidyList | null>(null);
  const [seen, setSeen] = useState<Record<string, Scanned>>({}), [picked, setPicked] = useState<Set<string>>(new Set()), [tab, setTab] = useState<Tab>('fix'), [shown, setShown] = useState(PAGE);
  const [work, setWork] = useState<{kind: 'scan' | 'apply' | 'restore'; done: number; total: number} | null>(null), [error, setError] = useState(''), [open, setOpen] = useState('');
  const round = useRef(0), url = `${API}/${classId}`;

  useEffect(() => {
    call<{classes: {id: string; name: string}[]}>(API).then(r => {setClasses(r.classes); setClassId(r.classes.some(c => c.id === start) ? start : r.classes[0]?.id || '');}).catch(e => {setClasses([]); setError(e.message);});
    return () => {round.current++;};
  }, [start]);
  const load = useCallback(async (id: string) => {
    const mine = ++round.current; setList(null); setSeen({}); setPicked(new Set()); setWork(null); setError(''); setTab('fix');
    try {const data = await call<TidyList>(`${API}/${id}`); if (round.current === mine) setList(data);} catch (e) {if (round.current === mine) setError((e as Error).message);}
  }, []);
  useEffect(() => {if (classId) void load(classId);}, [classId, load]);

  const rows = useMemo(() => new Map(list?.items.map(r => [r.key, r])), [list]);
  const groups = useMemo(() => {
    const out: Record<Tab, TidyRow[]> = {fix: [], check: [], plain: [], done: []};
    for (const row of list?.items ?? []) {const s = seen[row.key]; if (!s) continue; out[row.done ? 'done' : s.trust === 'check' ? 'check' : changes(s.recipe) ? 'fix' : 'plain'].push(row);}
    return out;
  }, [list, seen]);
  const left = (list?.items ?? []).filter(r => !seen[r.key]).length, count = [...picked].filter(k => !rows.get(k)?.done).length;

  /** Two requests at a time; a failed one is told at the end and can be repeated. */
  async function go<T>(kind: 'scan' | 'apply' | 'restore', batches: T[][], run: (batch: T[], live: () => boolean) => Promise<number>) {
    const mine = round.current, live = () => round.current === mine, total = batches.reduce((n, b) => n + b.length, 0), queue = [...batches]; let failed = 0, message = '';
    setError(''); setWork({kind, done: 0, total});
    await Promise.all([0, 1].map(async () => {
      for (let batch = queue.shift(); batch && live(); batch = queue.shift()) {
        try {failed += await run(batch, live);} catch (e) {failed += batch.length; message = (e as Error).message;}
        const size = batch.length; if (live()) setWork(w => w && {...w, done: w.done + size});
      }
    }));
    if (!live()) return;
    setWork(null); if (failed) setError(`${failed}장은 ${kind === 'scan' ? '살펴보지' : kind === 'apply' ? '다듬지' : '되돌리지'} 못했어요. ${message || '다시 눌러 주세요.'}`);
  }
  const scan = () => go('scan', parts((list?.items ?? []).filter(r => !seen[r.key]).map(r => r.key), SCAN_BATCH), async (keys, live) => {
    const {items} = await call<{items: Scanned[]}>(url + '/scan', {keys});
    if (!live()) return 0;
    const fine = items.filter(i => !i.error);
    setSeen(s => ({...s, ...Object.fromEntries(fine.map(i => [i.key, i]))}));
    setPicked(p => new Set([...p, ...fine.filter(i => pickedAtFirst(i)).map(i => i.key)]));
    return items.length - fine.length;
  });
  const settle = (results: Outcome[], done: boolean) => {
    const ok = new Map(results.filter(r => r.ok).map(r => [r.key, r]));
    setList(l => l && {...l, items: l.items.map(r => ok.has(r.key) ? {...r, done} : r)});
    setPicked(p => new Set([...p].filter(k => !ok.has(k))));
    return results.length - ok.size;
  };
  const apply = () => go('apply', parts([...picked].filter(k => !rows.get(k)?.done && seen[k]), APPLY_BATCH), async (keys, live) => {
    const {items} = await call<{items: Outcome[]}>(url + '/apply', {items: keys.map(key => ({key, recipe: seen[key].recipe}))});
    return live() ? settle(items, true) : 0;
  });
  const again = async (keys: string[]) => {const {items} = await call<{items: Scanned[]}>(url + '/scan', {keys}); setSeen(s => ({...s, ...Object.fromEntries(items.filter(i => !i.error).map(i => [i.key, i]))}));};
  const restoreAll = () => {
    if (!window.confirm(`다듬은 사진 ${groups.done.length}장을 모두 원래 사진으로 되돌릴까요?`)) return;
    void go('restore', parts(groups.done.map(r => r.key), RESTORE_BATCH), async (keys, live) => {const {items} = await call<{items: Outcome[]}>(url + '/restore', {keys}); if (!live()) return 0; const failed = settle(items, false); await again(keys).catch(() => {}); return failed;});
  };
  async function single(path: 'apply' | 'restore', body: unknown, done: boolean, key: string, recipe?: Recipe) {
    const {items: [result]} = await call<{items: Outcome[]}>(`${url}/${path}`, body);
    if (!result?.ok) throw new Error(result?.message || '잠시 후 다시 시도해 주세요.');
    settle([result], done);
    if (recipe && done) setSeen(s => ({...s, [key]: {...s[key], recipe, trust: 'saved', after: result.after || s[key].after}})); else await again([key]).catch(() => {});
  }
  const toggle = (key: string) => setPicked(p => {const next = new Set(p); if (!next.delete(key)) next.add(key); return next;});
  const now = groups[tab], pick = tab === 'fix' || tab === 'check', every = now.length > 0 && now.every(r => picked.has(r.key)), label = {scan: '사진을 살펴보고 있어요', apply: '사진을 다듬고 있어요', restore: '원래 사진으로 되돌리고 있어요'};

  return <div className="cbk tdy">
    <Link className="tdy-back" href="/teacher/books"><ArrowLeft size={17}/>문집 만들기</Link>
    <header className="cbk-head"><div><h1 className="page-title">사진 다듬기</h1><p className="page-description">종이만 남게 자르고, 비뚤어진 사진을 펴고, 뿌연 사진을 선명하게 해요. 전시실과 문집에 함께 바뀌어요.</p></div>
      {!!classes && classes.length > 1 && <label>학급<select value={classId} disabled={!!work} onChange={e => setClassId(e.target.value)}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</header>
    {error && <p className="cbk-error" role="alert">{error}</p>}
    {!classes || classId && !list && !error ? <p className="cbk-status" role="status"><LoaderCircle className="spin" size={20}/>작품을 세고 있어요</p> : !classes.length ? !error && <p className="cbk-empty">먼저 학급을 만들어 주세요.</p> : list && !list.items.length ? <p className="cbk-empty">다듬을 작품 사진이 아직 없어요.</p> : list && <>
      {(!!left || work?.kind === 'scan') && <section className="cbk-step"><h2>먼저 사진을 살펴볼게요</h2>
        <p className="cbk-hint">작품 사진 {list.items.length}장{list.videos > 0 && ` (영상 ${list.videos}점은 빼요)`}. 살펴보기만 해서는 아무것도 바뀌지 않아요.</p>
        {!work && <div className="cbk-actions"><button type="button" className="cbk-button is-main" onClick={() => void scan()}><ScanLine size={18}/>{left < list.items.length ? `남은 ${left}장 살펴보기` : '사진 살펴보기'}</button></div>}</section>}
      {work && <section className="cbk-step" aria-live="polite"><div className="cbk-bar" role="progressbar" aria-label={label[work.kind]} aria-valuemin={0} aria-valuemax={work.total} aria-valuenow={work.done}><i style={{width: `${Math.max(2, work.done / work.total * 100)}%`}}/></div>
        <p className="cbk-progress"><span>{label[work.kind]}. 이 화면을 열어 두세요</span><b>{work.done} / {work.total}장</b></p></section>}
      {Object.keys(seen).length > 0 && <section className="cbk-step tdy-result-list">
        <div className="tdy-tabs" role="group" aria-label="사진 묶음">{TABS.map(([id, name]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => {setTab(id); setShown(PAGE);}}>{name}<b>{groups[id].length}</b></button>)}</div>
        <div className="tdy-lead"><p className="cbk-hint">{TABS.find(t => t[0] === tab)![2]}</p>
          {pick && now.length > 0 && <button type="button" className="cbk-button" disabled={!!work} onClick={() => setPicked(p => {const next = new Set(p); now.forEach(r => every ? next.delete(r.key) : next.add(r.key)); return next;})}>{every ? '모두 빼기' : '모두 고르기'}</button>}
          {tab === 'done' && now.length > 0 && <button type="button" className="cbk-button" disabled={!!work} onClick={restoreAll}><Undo2 size={17}/>모두 되돌리기</button>}</div>
        {!now.length ? <p className="cbk-empty">여기에 든 사진이 없어요.</p> : <ul className="tdy-cards">{now.slice(0, shown).map(row => {const s = seen[row.key], on = picked.has(row.key); return <li key={row.key} className={pick && on ? 'is-on' : ''}>
          <button type="button" className="tdy-open" disabled={!!work && work.kind !== 'scan'} aria-label={`${row.title} 크게 보고 고치기`} onClick={() => setOpen(row.key)}>
            <span className="tdy-pair"><img loading="lazy" src={s.before} alt=""/>{s.after && <><ArrowRight size={16}/><img loading="lazy" src={s.after} alt=""/></>}</span>
            <strong>{row.title}</strong><small>{[row.who, row.room].filter(Boolean).join(' · ')}</small></button>
          {pick && <label><input type="checkbox" checked={on} disabled={!!work && work.kind !== 'scan'} onChange={() => toggle(row.key)}/><span>다듬기</span></label>}</li>;})}</ul>}
        {now.length > shown && <button type="button" className="cbk-button" onClick={() => setShown(n => n + PAGE)}>더 보기 ({now.length - shown}장)</button>}
      </section>}
      {!work && count > 0 && <div className="tdy-bar"><span><Check size={18}/>{count}장을 골랐어요</span><button type="button" className="cbk-button is-main" onClick={() => void apply()}><WandSparkles size={18}/>고른 사진 다듬기</button></div>}
    </>}
    {open && rows.get(open) && seen[open] && <TidyEditor key={open} row={rows.get(open)!} photo={seen[open]} onClose={() => setOpen('')}
      onTry={async recipe => (await call<{after: string}>(url + '/look', {key: open, recipe})).after}
      onSave={recipe => single('apply', {items: [{key: open, recipe}]}, changes(recipe), open, recipe)} onRestore={() => single('restore', {keys: [open]}, false, open)}/>}
  </div>;
}
