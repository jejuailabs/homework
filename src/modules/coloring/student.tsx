'use client';
import {useCallback, useEffect, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {ColoringFault, coloringApi, putImage, said, shotToJpeg} from './client';
import Desk, {type Painted} from './desk';
import type {Shot} from './engine/painter';
import type {Shape} from './engine/size';
import './ui.css';

type Item = {id: string; title: string; status: 'open' | 'closed'; shape: Shape; small: string | null; progress: number; done: boolean; thumb: string | null; room: {id: string; title: string} | null};
type View = {me: string; task: {id: string; title: string; status: 'open' | 'closed'; shape: Shape}; files: {line: string; map: string; small: string}; work: {drops: string; done: boolean; updatedAt: string | null}};
/** 이 기기에 적어 둔 그림. `base`는 그때 서버에 있던 그림의 시각이다. */
type Kept = Painted & {base: string | null};
const keptKey = (me: string, task: string) => `ourclass-coloring:${me}:${task}`;
function readKept(key: string): Kept | null {try {const value = JSON.parse(localStorage.getItem(key) ?? 'null'); return value && typeof value.drops === 'string' ? value : null;} catch {return null;}}
const writeKept = (key: string, value: Kept) => {try {localStorage.setItem(key, JSON.stringify(value));} catch {}};
const dropKept = (key: string) => {try {localStorage.removeItem(key);} catch {}};
const SAVE_EVERY = 12_000;

export default function ColoringStudent() {
  const query = useSearchParams(), router = useRouter(), open = query.get('task') ?? '';
  const [items, setItems] = useState<Item[] | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => {try {setItems((await coloringApi<{tasks: Item[]}>('student')).tasks); setError('');} catch (cause) {setError(said(cause));}}, []);
  useEffect(() => {if (!open) void load();}, [load, open]);
  const go = (id: string) => router.replace(`/student/coloring${id ? `?task=${id}` : ''}`, {scroll: false});
  if (open) return <ColoringDesk key={open} taskId={open} onClose={() => go('')}/>;
  return <div className="clr clr-page">
    <header className="clr-top"><h1>컬러링</h1></header>
    {error && <p className="clr-bad" role="alert">{error} <button type="button" onClick={() => void load()}>다시 불러오기</button></p>}
    {!items && !error && <p className="clr-quiet" role="status">불러오는 중이에요</p>}
    {items && !items.length && <p className="clr-none">아직 나눠 받은 컬러링이 없어요. 선생님이 나눠 주면 여기에 보여요.</p>}
    {!!items?.length && <ul className="clr-grid is-student">{items.map(item => <li key={item.id}>
      <button type="button" className="clr-card" onClick={() => go(item.id)}><span className="clr-pic">{(item.thumb || item.small) && <img src={(item.thumb || item.small)!} alt=""/>}</span><strong>{item.title}</strong>
        <small className={item.done ? 'is-done' : ''}>{item.room ? '전시실에 걸렸어요' : item.done ? '선생님께 냈어요' : item.status === 'closed' ? '끝난 컬러링이에요' : item.progress ? `${item.progress}% 칠했어요` : '아직 안 칠했어요'}</small></button>
      {item.room && <a className="clr-link" href={`/student/exhibitions?exhibition=${item.room.id}`}>전시실 가기</a>}
    </li>)}</ul>}
  </div>;
}

function ColoringDesk({taskId, onClose}: {taskId: string; onClose: () => void}) {
  const [view, setView] = useState<View | null>(null), [drops, setDrops] = useState<string | null>(null), [error, setError] = useState(''), [state, setState] = useState(''), [other, setOther] = useState<Kept | null>(null);
  const [asking, setAsking] = useState<{painted: Painted; snap: () => Promise<Shot>} | null>(null), [sending, setSending] = useState(false), [fault, setFault] = useState(''), [sent, setSent] = useState('');
  const base = useRef<string | null>(null), latest = useRef<Painted | null>(null), dirty = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined), busy = useRef<Promise<void> | null>(null), held = useRef(false);
  const key = view ? keptKey(view.me, taskId) : '';

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await coloringApi<View>(`student/${taskId}`), kept = readKept(keptKey(data.me, taskId));
      base.current = data.work.updatedAt; setView(data); setState(data.work.drops ? '저장됨' : '');
      if (kept && kept.drops !== data.work.drops && data.task.status === 'open') {
        // 이 기기에서 이어 칠한 것이면 그대로, 그사이 다른 기기에서도 칠했으면 아이가 고른다.
        if (kept.base === data.work.updatedAt) {latest.current = kept; dirty.current = true; setDrops(kept.drops);} else {held.current = true; setOther(kept);}
      } else setDrops(data.work.drops);
    } catch (cause) {setError(said(cause));}
  }, [taskId]);
  useEffect(() => {void load();}, [load]);

  /** 한 번에 하나씩 저장한다. 저장하는 사이 더 칠했으면 그것은 다음에 간다. */
  const save = useCallback(async (force = false, leaving = false): Promise<void> => {
    clearTimeout(timer.current);
    if (busy.current && !leaving) await busy.current.catch(() => {});
    const now = latest.current;
    if (!now || !dirty.current && !force || held.current) return;
    dirty.current = false; if (!leaving) setState('저장하는 중');
    const run = (async () => {
      try {
        const {updatedAt} = await coloringApi<{updatedAt: string}>(`student/${taskId}`, 'PUT', {...now, base: base.current, ...(force ? {force: true} : {})}, undefined, leaving);
        base.current = updatedAt; if (key) writeKept(key, {...(latest.current ?? now), base: updatedAt}); setState(dirty.current ? '' : '저장됨');
      } catch (cause) {
        dirty.current = true;
        if (cause instanceof ColoringFault && cause.code === 'OTHER_DEVICE') {held.current = true; setOther({...now, base: base.current});}
        else setState(cause instanceof ColoringFault && cause.code === 'CLOSED' ? '끝난 컬러링' : '이 기기에만 저장됨');
        throw cause;
      }
    })();
    busy.current = run; await run.finally(() => {if (busy.current === run) busy.current = null;});
  }, [taskId, key]);
  const changed = useCallback((painted: Painted) => {
    latest.current = painted; dirty.current = true; setState('');
    writeKept(key, {...painted, base: base.current});
    clearTimeout(timer.current); timer.current = setTimeout(() => {void save().catch(() => {});}, SAVE_EVERY);
  }, [key, save]);
  const saveNow = useRef(save); saveNow.current = save;
  useEffect(() => {
    const leave = () => {if (document.visibilityState === 'hidden') void saveNow.current(false, true).catch(() => {});};
    document.addEventListener('visibilitychange', leave); window.addEventListener('pagehide', leave);
    return () => {document.removeEventListener('visibilitychange', leave); window.removeEventListener('pagehide', leave); clearTimeout(timer.current); void saveNow.current(false, true).catch(() => {});};
  }, []);
  // 선생님 화면에 누가 칠하는지 보이도록 첫 저장은 빨리 한다.
  useEffect(() => {if (dirty.current && drops !== null) timer.current = setTimeout(() => {void save().catch(() => {});}, 1500);}, [drops, save]);

  const resolve = async (mine: boolean) => {
    const kept = other!; held.current = false; setOther(null);
    if (mine) {latest.current = kept; dirty.current = true; setDrops(kept.drops); await save(true).catch(() => {});}
    else {dropKept(key); latest.current = null; dirty.current = false; setDrops(null); await load();}
  };
  const send = async () => {
    if (!asking || !view) return;
    setSending(true); setFault('');
    try {
      latest.current = asking.painted; dirty.current = true; await save();
      const blob = await shotToJpeg(await asking.snap()), ticket = await coloringApi<{imageId: string; uploadUrl: string}>(`student/${taskId}/done`, 'POST', {size: blob.size});
      await putImage(ticket.uploadUrl, blob);
      const done = await coloringApi<{updatedAt: string; thumb: string}>(`student/${taskId}/done`, 'POST', {size: blob.size, imageId: ticket.imageId});
      base.current = done.updatedAt; writeKept(key, {...asking.painted, base: done.updatedAt}); setAsking(null); setSent(done.thumb);
    } catch (cause) {setFault(said(cause));} finally {setSending(false);}
  };

  if (error) return <div className="clr clr-page"><p className="clr-bad" role="alert">{error} <button type="button" onClick={() => void load()}>다시 불러오기</button></p><button type="button" className="clr-plain" onClick={onClose}>컬러링 목록</button></div>;
  if (!view) return <div className="clr clr-page"><p className="clr-quiet" role="status">도안을 불러오는 중이에요</p></div>;
  const closed = view.task.status !== 'open', share = asking?.painted.progress ?? 0;
  const choice = other && <div className="clr-over"><section className="clr-sheet" role="dialog" aria-modal="true" aria-label="이어서 칠할 그림 고르기"><h2>어느 그림을 이어서 칠할까요?</h2><p>다른 기기에서도 이 도안을 칠했어요. 고르지 않은 그림은 사라져요.</p><div className="is-two"><button type="button" onClick={() => void resolve(false)}>다른 기기 그림</button><button type="button" className="is-main" onClick={() => void resolve(true)}>이 기기 그림</button></div></section></div>;
  if (drops === null) return <div className="clr">{choice ?? <p className="clr-quiet" role="status">도안을 불러오는 중이에요</p>}</div>;
  return <Desk key={drops === view.work.drops ? 'server' : 'kept'} title={view.task.title} shape={view.task.shape} line={view.files.line} map={view.files.map} backup={`/api/coloring/student/${taskId}/file`} drops={drops} state={state} locked={closed ? '선생님이 이 컬러링을 마쳤어요. 내가 칠한 그림을 볼 수 있어요.' : undefined}
    onChange={changed} onDone={(painted, snap) => {setFault(''); setAsking({painted, snap});}} onClose={onClose} doneLabel={view.work.done || sent ? '다시 내기' : '다 했어요'}>
    {choice}
    {asking && <div className="clr-over"><section className="clr-sheet" role="dialog" aria-modal="true" aria-label="선생님께 내기"><h2>{share < 90 ? '아직 하얀 칸이 남아 있어요' : '다 칠했네요!'}</h2><p className={fault ? 'is-bad' : ''} role={fault ? 'alert' : undefined}>{fault || (share < 90 ? `지금까지 ${share}% 칠했어요. 이대로 선생님께 낼까요?` : '선생님께 내면 전시실에 걸릴 수 있어요. 낸 뒤에도 더 칠해서 다시 낼 수 있어요.')}</p>
      <div><button type="button" disabled={sending} onClick={() => setAsking(null)}>더 칠하기</button><button type="button" className="is-main" disabled={sending} onClick={() => void send()}>{sending ? '내는 중이에요' : '선생님께 내기'}</button></div></section></div>}
    {sent && !asking && <div className="clr-over"><section className="clr-sheet" role="dialog" aria-modal="true" aria-label="냈어요"><h2>선생님께 냈어요</h2><img src={sent} alt="내가 칠한 그림"/><div><button type="button" onClick={() => setSent('')}>더 칠하기</button><button type="button" className="is-main" onClick={onClose}>다 했어요</button></div></section></div>}
  </Desk>;
}
