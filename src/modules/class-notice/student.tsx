'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {ArrowLeft, Check, ChevronRight, LoaderCircle, NotebookPen} from 'lucide-react';
import {NoticeContent, message, noticeApi} from './parts';
import {dayLabel, type NoticeFile, type NoticeItem} from './policy';

type Notice = {id: string; date: string; publishAt: string; edited: boolean; personal: boolean; confirmed: boolean; items: NoticeItem[]; files: NoticeFile[]};
type Data = {available: boolean; today: string; notices: Notice[]};

function useNotices() {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(''), [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    noticeApi<Data>('student', 'GET', undefined, controller.signal).then(value => {setData(value); setError('');}).catch(cause => {if (!controller.signal.aborted) setError(message(cause));});
    return () => controller.abort();
  }, [reload]);
  async function confirm(id: string) {
    if (busy) return;
    setBusy(id); setError('');
    try {await noticeApi(`student/${id}/confirm`, 'POST', {}); setData(old => old && {...old, notices: old.notices.map(row => row.id === id ? {...row, confirmed: true} : row)});}
    catch (cause) {setError(message(cause));} finally {setBusy('');}
  }
  return {data, error, busy, confirm, retry: () => {setError(''); setReload(value => value + 1);}};
}

function Card({notice, today, busy, onConfirm}: {notice: Notice; today: string; busy: boolean; onConfirm: () => void}) {
  return <article className={`cn-card cn-mine${notice.confirmed ? ' is-read' : ''}`}>
    <header><h3>{notice.date === today ? '오늘 ' : ''}{dayLabel(notice.date)}</h3><div className="cn-badges">{notice.personal && <span className="cn-badge is-today">나에게 온 알림</span>}{notice.edited && <span className="cn-badge">수정됨</span>}</div></header>
    <NoticeContent items={notice.items} files={notice.files} fileHref={fileId => `/api/class-notice/files/${notice.id}/${fileId}`}/>
    {notice.confirmed ? <p className="cn-done"><Check size={18}/>확인했어요</p> : <button type="button" className="ws-button ws-button-primary cn-confirm" disabled={busy} onClick={onConfirm}>{busy ? <LoaderCircle className="ws-spin" size={18}/> : <Check size={18}/>}다 읽고 확인했어요</button>}
  </article>;
}

/** 학생 첫 화면의 알림장 칸. 알림장이 열리지 않은 학급이거나 불러오지 못하면 아무것도 보이지 않아 숙제 화면은 그대로다. */
export function StudentNoticeCard() {
  const {data, error, busy, confirm} = useNotices();
  if (!data?.available || !data.notices.length) return null;
  // 오늘 것과 아직 안 본 것만. 예전 것을 다 봤고 오늘 것이 없으면 한 줄만 남는다.
  const shown = data.notices.filter(notice => notice.date === data.today || !notice.confirmed).slice(0, 3);
  return <section className="cn cn-home" aria-label="알림장">
    <div className="cn-home-head"><h2><NotebookPen size={20} aria-hidden="true"/>알림장</h2><Link href="/student/notices">{shown.length ? '모두 보기' : '지난 알림장 보기'}<ChevronRight size={16}/></Link></div>
    {shown.length ? shown.map(notice => <Card key={notice.id} notice={notice} today={data.today} busy={busy === notice.id} onConfirm={() => void confirm(notice.id)}/>) : <p className="cn-quiet">오늘 알림장은 아직 없어요.</p>}
    {error && <p className="cn-error" role="alert">{error}</p>}
  </section>;
}

export default function NoticeStudent() {
  const {data, error, busy, confirm, retry} = useNotices();
  return <div className="ws cn cn-narrow">
    <Link className="cn-back" href="/student"><ArrowLeft size={17}/>숙제로</Link>
    <header className="cn-head"><h1>알림장</h1></header>
    {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={retry}>다시 시도</button></div>}
    {!data && !error && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>}
    {data && !data.notices.length && <section className="ws-empty"><NotebookPen size={30}/><p>아직 받은 알림장이 없어요.</p></section>}
    {data && <div className="cn-list">{data.notices.map(notice => <Card key={notice.id} notice={notice} today={data.today} busy={busy === notice.id} onConfirm={() => void confirm(notice.id)}/>)}</div>}
    {data && !!data.notices.length && <p className="cn-quiet">최근 한 달 알림장이 보여요.</p>}
  </div>;
}
