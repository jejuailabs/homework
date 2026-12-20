'use client';
import {useCallback, useEffect, useState} from 'react';
import {LoaderCircle, NotebookPen, RefreshCw} from 'lucide-react';
import {NoticeContent} from './parts';
import {FAMILY_DAYS, dayLabel, seoulDay, type NoticeFile, type NoticeItem} from './policy';

type Data = {className: string; expiresAt: string; today: string; notices: {id: string; date: string; edited: boolean; items: NoticeItem[]; files: NoticeFile[]}[]};

/** 학부모 화면: 로그인도 입력도 없다. 반 전체 알림장만 읽는다. */
export default function NoticeFamily({token}: {token: string}) {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const base = `/api/class-notice-family/${encodeURIComponent(token)}`;
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError('');
    try {
      const response = await fetch(base, {cache: 'no-store', referrerPolicy: 'no-referrer', signal}), value = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(value.error || '알림장을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      setData(value);
    } catch (cause) {if (!signal?.aborted) setError(cause instanceof TypeError ? '인터넷 연결을 확인해 주세요.' : (cause as Error).message);} finally {if (!signal?.aborted) setLoading(false);}
  }, [base]);
  useEffect(() => {const controller = new AbortController(); void load(controller.signal); return () => controller.abort();}, [load]);
  return <div className="ws cn cn-narrow cn-family">
    {data && <header className="cn-family-head"><NotebookPen size={26} aria-hidden="true"/><div><h1>{data.className} 알림장</h1><p>최근 {FAMILY_DAYS / 7}주 알림장이에요</p></div><button type="button" className="ws-icon-btn" aria-label="새로 고침" disabled={loading} onClick={() => void load()}>{loading ? <LoaderCircle className="ws-spin" size={20}/> : <RefreshCw size={20}/>}</button></header>}
    {loading && !data && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>}
    {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => void load()}>다시 시도</button></div>}
    {data && !data.notices.length && <section className="ws-empty"><p>최근 {FAMILY_DAYS / 7}주 동안 나간 알림장이 없어요.</p></section>}
    {data && <div className="cn-list">{data.notices.map(notice => <article className="cn-card" key={notice.id}>
      <header><h2>{dayLabel(notice.date)}</h2><div className="cn-badges">{notice.date === data.today && <span className="cn-badge is-today">오늘</span>}{notice.edited && <span className="cn-badge">수정됨</span>}</div></header>
      <NoticeContent items={notice.items} files={notice.files} fileHref={fileId => `${base}/${notice.id}/${fileId}`}/>
    </article>)}</div>}
    {data && <p className="cn-quiet cn-family-foot">이 주소는 {dayLabel(seoulDay(Date.parse(data.expiresAt)))}까지 열려요. 주소를 아는 사람은 누구나 볼 수 있으니 다른 곳에 올리지 말아 주세요.</p>}
  </div>;
}
