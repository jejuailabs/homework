'use client';
import {useCallback, useEffect, useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {ChevronDown, Clock, LoaderCircle, MonitorUp, PencilLine, Plus, QrCode, RefreshCw, Trash2, Users} from 'lucide-react';
import {classMetadataFetch} from '@/lib/class-metadata-cache';
import BigScreen from './big-screen';
import NoticeEditor, {type EditorNotice} from './editor';
import {NoticeContent, message, noticeApi} from './parts';
import {addDays, dayLabel, timeLabel, type Pupil} from './policy';
import SharePanel, {type Share} from './share-panel';

type Classroom = {id: string; name: string};
type Notice = EditorNotice & {createdAt: string; editedAt: string | null; reads: {total: number; read: number; unread: string[]}};
type Board = {class: Classroom; from: string; to: string; today: string; students: Pupil[]; notices: Notice[]; share: Share | null};

export default function NoticeTeacher() {
  const query = useSearchParams();
  const [classes, setClasses] = useState<Classroom[] | null>(null), [classId, setClassId] = useState(query.get('classId') ?? ''), [board, setBoard] = useState<Board | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [reload, setReload] = useState(0);
  const [older, setOlder] = useState<Notice[]>([]), [from, setFrom] = useState(''), [more, setMore] = useState(false);
  const [editing, setEditing] = useState<'new' | Notice | null>(null), [sharing, setSharing] = useState(false), [big, setBig] = useState<Notice | null>(null), [said, setSaid] = useState('');
  useEffect(() => {
    let alive = true;
    classMetadataFetch('/api/classes').then(async response => {
      if (!response.ok) throw new Error('학급을 불러오지 못했어요.');
      const rows = (await response.json()).classes as Classroom[];
      if (!alive) return;
      setClasses(rows); setClassId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? ''); if (!rows.length) setLoading(false);
    }).catch(cause => {if (alive) {setError(message(cause)); setLoading(false);}});
    return () => {alive = false;};
  }, [reload]);
  const ready = !!classes?.some(row => row.id === classId);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!ready) return;
    setLoading(true); setError('');
    try {const next = await noticeApi<Board>(`classes/${classId}`, 'GET', undefined, signal); setBoard(next); setFrom(next.from); setOlder([]);}
    catch (cause) {if (!signal?.aborted) {setBoard(null); setError(message(cause));}} finally {if (!signal?.aborted) setLoading(false);}
  }, [classId, ready]);
  useEffect(() => {const controller = new AbortController(); void load(controller.signal); return () => controller.abort();}, [load]);
  async function loadOlder() {
    setMore(true);
    try {const to = addDays(from, -1), next = await noticeApi<Board>(`classes/${classId}?from=${addDays(to, -30)}&to=${to}`); setOlder(old => [...old, ...next.notices]); setFrom(next.from); if (!next.notices.length) setSaid(`${dayLabel(next.from)}까지 찾아봤지만 알림장이 없어요.`);}
    catch (cause) {setError(message(cause));} finally {setMore(false);}
  }
  async function remove(notice: Notice) {
    if (!window.confirm(`${dayLabel(notice.date)} 알림장을 지울까요? 학생과 학부모 화면에서도 사라져요.`)) return;
    try {await noticeApi(`notices/${notice.id}`, 'DELETE'); setSaid('알림장을 지웠어요.'); await load();} catch (cause) {setError(message(cause));}
  }
  const saved = (text: string) => {setEditing(null); setSaid(text); void load();};
  const rows = board ? [...board.notices, ...older] : [];
  return <div className="ws cn">
    <header className="cn-head"><h1>알림장</h1><div className="cn-row">
      <button type="button" className="ws-button ws-button-light" aria-expanded={sharing} disabled={!board} onClick={() => setSharing(!sharing)}><QrCode size={17}/>학부모 링크</button>
      <button type="button" className="ws-button ws-button-primary" disabled={!board || editing === 'new'} onClick={() => {setEditing('new'); setSaid('');}}><Plus size={17}/>새 알림장</button>
    </div></header>
    {!!classes?.length && <label className="ws-class-select cn-class"><Users size={18}/><select aria-label="학급" value={classId} disabled={!!editing} onChange={event => {setClassId(event.target.value); setBoard(null); setSharing(false); setSaid('');}}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
    <p className="cn-said" role="status">{said}</p>
    {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => classes ? void load() : setReload(value => value + 1)}><RefreshCw size={15}/> 다시 시도</button></div>}
    {sharing && board && <section className="cn-panel" aria-label="학부모 링크"><div className="cn-panel-head"><h2>학부모 링크</h2></div><SharePanel key={classId} classId={classId} className={board.class.name} share={board.share} onChange={share => setBoard(old => old && {...old, share})}/></section>}
    {editing && board && <NoticeEditor key={editing === 'new' ? 'new' : editing.id} classId={classId} students={board.students} shared={!!board.share} notice={editing === 'new' ? undefined : editing} onSaved={saved} onClose={() => setEditing(null)}/>}
    {loading && !board && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>}
    {classes && !classes.length && <section className="ws-empty"><Users size={30}/><p>학급을 먼저 만들어 주세요.</p></section>}
    {board && !rows.length && !editing && <section className="ws-empty cn-empty"><h2>아직 알림장이 없어요</h2><p>새 알림장에서 오늘 낸 숙제를 불러와 바로 쓸 수 있어요.</p></section>}
    {board && <div className="cn-list">{rows.map(notice => <NoticeCard key={notice.id} notice={notice} today={board.today} students={board.students} onEdit={() => {setEditing(notice); setSaid('');}} onBig={() => setBig(notice)} onRemove={() => void remove(notice)}/>)}</div>}
    {board && !!rows.length && <button type="button" className="ws-button ws-button-light cn-more" disabled={more} onClick={() => void loadOlder()}>{more ? <LoaderCircle className="ws-spin" size={16}/> : <ChevronDown size={16}/>}지난 알림장 더 보기</button>}
    {big && <BigScreen date={big.date} items={big.items} onClose={() => setBig(null)}/>}
  </div>;
}

function NoticeCard({notice, today, students, onEdit, onBig, onRemove}: {notice: Notice; today: string; students: Pupil[]; onEdit: () => void; onBig: () => void; onRemove: () => void}) {
  const [open, setOpen] = useState(false), {total, read, unread} = notice.reads, names = new Map(students.map(student => [student.id, student]));
  return <article className={`cn-card${notice.published ? '' : ' is-later'}`}>
    <header><h2>{dayLabel(notice.date)}</h2><div className="cn-badges">
      {notice.date === today && <span className="cn-badge is-today">오늘</span>}
      {!notice.published && <span className="cn-badge is-wait"><Clock size={13}/>{timeLabel(notice.publishAt)} 예약</span>}
      {notice.targetStudentIds && <span className="cn-badge">{total}명에게만</span>}
      {notice.editedAt && <span className="cn-badge">수정됨</span>}
    </div></header>
    <NoticeContent items={notice.items} files={notice.files} fileHref={fileId => `/api/class-notice/files/${notice.id}/${fileId}`}/>
    {notice.published && !!total && <div className="cn-reads">
      <button type="button" aria-expanded={open} disabled={!unread.length} onClick={() => setOpen(!open)}><span className="cn-bar" aria-hidden="true"><i style={{width: `${read / total * 100}%`}}/></span><b>{read}/{total}명 확인</b>{unread.length ? <span>안 본 학생 {unread.length}명<ChevronDown size={15}/></span> : <span>모두 봤어요</span>}</button>
      {open && <ul>{unread.map(id => {const pupil = names.get(id); return pupil ? <li key={id}>{pupil.number} {pupil.name}</li> : null;})}</ul>}
    </div>}
    <footer className="cn-row"><button type="button" className="cn-text" onClick={onBig}><MonitorUp size={16}/>크게 띄우기</button><button type="button" className="cn-text" onClick={onEdit}><PencilLine size={16}/>고치기</button><button type="button" className="cn-text is-danger" onClick={onRemove}><Trash2 size={16}/>지우기</button></footer>
  </article>;
}
