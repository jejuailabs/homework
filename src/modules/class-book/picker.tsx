'use client';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, ChevronLeft, ChevronRight, ImagePlus, LoaderCircle, Play, Search, Trash2, X} from 'lucide-react';
import {VIEW_BATCH, searchTopics, type Seen, type Shape} from './policy';
import AddPictures from './add-pictures';
import type {Made, Topic, TopicWork, WorkView} from './types';

const MADE: Record<Made, string> = {homework: '숙제', exhibition: '전시', added: '직접 추가'};
const MADES: [Made, string][] = [['homework', '숙제'], ['exhibition', '전시'], ['added', '직접 추가']];
const SHAPES: [Shape, string][] = [['photo', '사진'], ['video', '영상'], ['text', '글'], ['other', '기타']];
const PAGE = 24;
type Props = {
  url: string; topics: Topic[]; off: Set<string>; onOff: (next: Set<string>) => void; from: string; to: string; onRange: (which: 'from' | 'to', value: string) => void;
  /** In the 문집 서랍 view a box means "in the drawer". */
  drawer?: boolean;
  studentId: string; students: {id: string; name: string}[]; call: <T>(url: string, init?: RequestInit) => Promise<T>; onReload: () => Promise<void>;
};

/** Which works go in the book: a list of titles, each opening to show what is really in it. */
export default function Picker({url, topics, off, onOff, from, to, onRange, studentId, students, call, onReload, drawer}: Props) {
  const [shape, setShape] = useState<Shape>('all'), [made, setMade] = useState<'all' | Made>('all'), [text, setText] = useState(''), [open, setOpen] = useState<Set<string>>(new Set()), [adding, setAdding] = useState(false), [look, setLook] = useState<{topic: string; at: number} | null>(null), [error, setError] = useState('');
  const [views, setViews] = useState<Record<string, WorkView>>({}), asked = useRef(new Set<string>());
  const base = useMemo(() => ({from, to, studentId}), [from, to, studentId]);
  const count = useCallback((s: Shape, m: 'all' | Made) => searchTopics(topics, {...base, shape: s, made: m, text}).reduce((n, t) => n + t.works.length, 0), [topics, base, text]);
  const list = useMemo(() => searchTopics(topics, {...base, shape, made, text}), [topics, base, shape, made, text]);
  const tags = useMemo(() => {const n = new Map<string, number>(); for (const t of topics) for (const tag of t.tags ?? []) n.set(tag, (n.get(tag) ?? 0) + t.works.length); return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).slice(0, 12).map(([tag]) => tag);}, [topics]);
  const shown = useMemo(() => list.flatMap(s => s.works.map(w => w.key)), [list]), inside = shown.filter(k => !off.has(k)).length, narrowed = shape !== 'all' || made !== 'all' || !!text.trim();

  const put = (keys: string[], include: boolean) => {const next = new Set(off); for (const k of keys) if (include) next.delete(k); else next.add(k); onOff(next);};
  const show = useCallback(async (keys: string[]) => {
    const fresh = keys.filter(k => !asked.current.has(k)).slice(0, VIEW_BATCH);
    if (!fresh.length) return;
    fresh.forEach(k => asked.current.add(k));
    try {const {items} = await call<{items: WorkView[]}>(url + '/works', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({keys: fresh})}); setViews(v => ({...v, ...Object.fromEntries(items.map(i => [i.key, i]))})); setError('');}
    catch (e) {fresh.forEach(k => asked.current.delete(k)); setError((e as Error).message);}
  }, [call, url]);
  const toggleOpen = (key: string) => setOpen(o => {const next = new Set(o); if (!next.delete(key)) next.add(key); return next;});
  const remove = async (key: string) => {
    if (!window.confirm('직접 추가한 이 사진을 지울까요? 되돌릴 수 없어요.')) return;
    try {await call(`${url}/added/${key.slice(4)}`, {method: 'DELETE'}); setLook(null); await onReload();} catch (e) {setError((e as Error).message);}
  };
  const seen = look && list.find(s => s.topic.key === look.topic);

  return <div className="cbp">
    <div className="cbp-range"><label>시작일<input type="date" value={from} max={to} onChange={e => e.target.value && onRange('from', e.target.value)}/></label><label>종료일<input type="date" value={to} min={from} onChange={e => e.target.value && onRange('to', e.target.value)}/></label></div>
    <div className="cbp-find">
      <label className="cbp-search"><Search size={18} aria-hidden="true"/><input type="search" value={text} maxLength={60} placeholder="제목·이름·태그 찾기 (예: 수학)" aria-label="제목, 이름, 태그로 찾기" onChange={e => setText(e.target.value)}/></label>
      {!!tags.length && <div className="cbp-chips cbp-tags" role="group" aria-label="태그"><span>태그</span><div>{tags.map(tag => <button type="button" key={tag} aria-pressed={text.trim() === '#' + tag} onClick={() => setText(text.trim() === '#' + tag ? '' : '#' + tag)}>#{tag}</button>)}</div></div>}
      <Chips<Shape> label="종류로 보기" options={SHAPES} value={shape} count={v => count(v, made)} onChange={setShape}/>
      <Chips<'all' | Made> label="온 곳으로 보기" options={MADES} value={made} count={v => count(shape, v)} onChange={setMade}/>
      {shape === 'video' && <p className="cbk-hint">영상은 문집에 대표 장면 한 장으로 들어가요.</p>}{shape === 'other' && <p className="cbk-hint">소리가 함께 있는 작품이에요. 문집에는 사진만 들어가요.</p>}{shape === 'text' && <p className="cbk-hint">사진과 함께 쓴 글이 있는 작품이에요.</p>}
    </div>
    <div className="cbp-bulk"><label className="cbp-all"><Box all={!!shown.length && inside === shown.length} some={inside > 0} label={`${narrowed ? '찾은 작품' : '작품'} 모두 ${drawer ? '담기' : '넣기'}`} onChange={include => put(shown, include)}/><span><b>{inside.toLocaleString()}점 {drawer ? '담았어요' : '넣어요'}</b><small>{narrowed ? '찾은 ' : ''}{shown.length.toLocaleString()}점 중{inside < shown.length && ` · ${(shown.length - inside).toLocaleString()}점은 빠져요`}</small></span></label>
      <div><button type="button" className="cbk-button" disabled={!shown.length || inside === shown.length} onClick={() => put(shown, true)}>{(narrowed ? '찾은 것 ' : '') + (drawer ? '모두 담기' : '모두 넣기')}</button><button type="button" className="cbk-button" disabled={!inside} onClick={() => put(shown, false)}>{narrowed ? '찾은 것 모두 빼기' : '모두 빼기'}</button></div></div>
    {error && <p className="cbk-error" role="alert">{error}</p>}
    {!list.length ? <p className="cbk-empty">{narrowed ? '찾는 작품이 없어요.' : '이 기간에 담을 작품이 없어요. 아래에서 사진을 직접 추가할 수 있어요.'}</p> : <ul className="cbp-topics">
      {list.map(s => <TopicRow key={s.topic.key} seen={s} off={off} open={open.has(s.topic.key)} views={views} onOpen={() => toggleOpen(s.topic.key)} onPut={put} onShow={show} onLook={at => setLook({topic: s.topic.key, at})}/>)}</ul>}
    {adding ? <AddPictures url={url} students={students} studentId={studentId} from={from} to={to} call={call} onClose={() => setAdding(false)} onDone={onReload}/>
      : <button type="button" className="cbk-button cbp-add" onClick={() => setAdding(true)}><ImagePlus size={19}/>빠진 작품 직접 추가하기</button>}
    {look && seen && seen.works[look.at] && <Viewer seen={seen} at={look.at} views={views} off={off} onShow={show} onAt={at => setLook({...look, at})} onPut={put} onRemove={remove} onClose={() => setLook(null)}/>}
  </div>;
}

/** Narrows what the list shows. Nothing is lit until one is pressed, so it never reads as "these are chosen"; pressing it again shows everything. */
function Chips<T extends string>({label, options, value, count, onChange}: {label: string; options: [T, string][]; value: T; count: (v: T) => number; onChange: (v: T) => void}) {
  return <div className="cbp-chips" role="group" aria-label={label}><span>{label}</span>{options.map(([id, name]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => onChange(value === id ? 'all' as T : id)}>{name}<b>{count(id).toLocaleString()}</b>{value === id && <X size={14} aria-hidden="true"/>}</button>)}</div>;
}
/** A box that is also able to say "some of them". */
function Box({all, some, label, onChange}: {all: boolean; some: boolean; label: string; onChange: (include: boolean) => void}) {
  return <input type="checkbox" checked={all} aria-label={label} ref={el => {if (el) el.indeterminate = some && !all;}} onChange={() => onChange(!all)}/>;
}
function shapes(works: TopicWork[]) {
  const video = works.filter(w => w.video).length, photo = works.length - video;
  return [photo && `사진 ${photo}`, video && `영상 ${video}`].filter(Boolean).join(' · ');
}
function TopicRow({seen: {topic, works}, off, open, views, onOpen, onPut, onShow, onLook}: {seen: Seen; off: Set<string>; open: boolean; views: Record<string, WorkView>; onOpen: () => void; onPut: (keys: string[], include: boolean) => void; onShow: (keys: string[]) => void; onLook: (at: number) => void}) {
  const [limit, setLimit] = useState(PAGE), inside = works.filter(w => !off.has(w.key)).length, visible = works.slice(0, limit), wanted = visible.map(w => w.key).join(' ');
  useEffect(() => {if (open && wanted) onShow(wanted.split(' '));}, [open, wanted, onShow]);
  return <li className={inside ? '' : 'is-off'}>
    <div className="cbp-row"><label className="cbp-box"><Box all={inside === works.length} some={inside > 0} label={`${topic.title} 넣기`} onChange={include => onPut(works.map(w => w.key), include)}/></label>
      <button type="button" className="cbp-title" aria-expanded={open} onClick={onOpen}><span><strong>{topic.title}</strong><small><em className={`is-${topic.made}`}>{MADE[topic.made]}</em>{shapes(works)}{topic.room !== topic.title && ` · ${topic.room}`}</small></span><b>{inside === works.length ? `${inside}점` : `${inside} / ${works.length}점`}</b><ChevronDown size={18}/></button></div>
    {open && <div className="cbp-inside"><ul>{visible.map((w, n) => {const v = views[w.key], on = !off.has(w.key); return <li key={w.key} className={on ? '' : 'is-off'}>
      <button type="button" aria-label={`${w.who} ${w.title} 크게 보기`} onClick={() => onLook(n)}>{v ? <img loading="lazy" src={v.thumb} alt=""/> : <span className="cbp-wait"/>}{w.video && <i><Play size={13}/>영상</i>}</button>
      <label><input type="checkbox" checked={on} onChange={() => onPut([w.key], !on)}/><span>{w.who || '함께 만든 작품'}{w.title !== topic.title && <small>{w.title}</small>}</span></label></li>;})}</ul>
      {works.length > limit && <button type="button" className="cbk-button" onClick={() => setLimit(n => n + PAGE)}>더 보기 ({works.length - limit}점)</button>}</div>}
  </li>;
}

function Viewer({seen: {topic, works}, at, views, off, onShow, onAt, onPut, onRemove, onClose}: {seen: Seen; at: number; views: Record<string, WorkView>; off: Set<string>; onShow: (keys: string[]) => void; onAt: (at: number) => void; onPut: (keys: string[], include: boolean) => void; onRemove: (key: string) => void; onClose: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null), work = works[at], view = views[work.key], on = !off.has(work.key);
  useEffect(() => {dialog.current?.showModal();}, []);
  useEffect(() => {onShow(works.slice(at, at + 6).map(w => w.key));}, [at, works, onShow]);
  const step = (by: number) => {if (works[at + by]) onAt(at + by);};
  return <dialog ref={dialog} className="cbk cbp-viewer" aria-label={`${topic.title} 작품 보기`} onCancel={e => {e.preventDefault(); onClose();}} onKeyDown={e => {if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1);}}>
    <header><div><strong>{topic.title}</strong><small>{work.who || '함께 만든 작품'}{work.title !== topic.title && ` · ${work.title}`} · {at + 1} / {works.length}</small></div><button type="button" className="cbk-icon" aria-label="닫기" onClick={onClose}><X size={20}/></button></header>
    <div className="cbp-stage">{!view ? <LoaderCircle className="spin" size={26}/> : view.video ? <video key={work.key} src={view.video} poster={view.full} controls playsInline preload="none"/> : <img key={work.key} src={view.full} alt={`${work.who} ${work.title}`}/>}</div>
    {view?.text && <p className="cbp-text">{view.text}</p>}
    <footer><button type="button" className="cbk-button" aria-label="이전 작품" disabled={!at} onClick={() => step(-1)}><ChevronLeft size={19}/></button>
      <label className="cbp-keep"><input type="checkbox" checked={on} onChange={() => onPut([work.key], !on)}/>문집에 넣기</label>
      {topic.made === 'added' && <button type="button" className="cbk-button" onClick={() => onRemove(work.key)}><Trash2 size={17}/>지우기</button>}
      <button type="button" className="cbk-button" aria-label="다음 작품" disabled={at === works.length - 1} onClick={() => step(1)}><ChevronRight size={19}/></button></footer>
  </dialog>;
}
