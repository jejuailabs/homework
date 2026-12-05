'use client';
import {useEffect, useState} from 'react';
import {CalendarPlus, RefreshCw, School, Search} from 'lucide-react';
import {mergeSchoolDays, type SchoolRef} from './school';
import type {DayNote, Plan} from './engine';

/**
 * 학사일정 화면 위의 "우리 학교" 칸. 학교를 한 번 고르면 나이스 공개 학사일정과 공휴일을 받아 계획에 얹는다.
 * 선생님이 직접 넣은 날은 지킨다. 받아 온 값은 학교 공식 발행이 아니라 공개 자료라고 늘 적어 둔다.
 */
async function api<T>(path: string, init?: {method?: string; body?: object}): Promise<T> {
  const response = await fetch(`/api/curriculum/${path}`, {method: init?.method ?? 'GET', cache: 'no-store', headers: init?.body ? {'Content-Type': 'application/json'} : undefined, body: init?.body ? JSON.stringify(init.body) : undefined});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? '처리하지 못했어요.');
  return data as T;
}

export function SchoolCalendarPanel({plan, onPlan}: {plan: Plan; onPlan: (plan: Plan) => void}) {
  const [school, setSchool] = useState<SchoolRef | null | undefined>(undefined), [ready, setReady] = useState(true);
  const [query, setQuery] = useState(plan.schoolName), [found, setFound] = useState<SchoolRef[] | null>(null), [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  useEffect(() => {api<{school: SchoolRef | null; ready: boolean}>('school').then(data => {setSchool(data.school); setReady(data.ready);}).catch(() => setSchool(null));}, []);

  async function search() {
    setBusy(true); setMessage('');
    try {setFound((await api<{schools: SchoolRef[]}>(`schools?q=${encodeURIComponent(query)}`)).schools);} catch (error) {setMessage((error as Error).message);} finally {setBusy(false);}
  }
  async function pick(value: SchoolRef) {
    setBusy(true); setMessage('');
    try {setSchool((await api<{school: SchoolRef}>('school', {method: 'POST', body: value})).school); setPicking(false); setFound(null); await load(false);}
    catch (error) {setMessage((error as Error).message);} finally {setBusy(false);}
  }
  async function load(refresh: boolean) {
    setBusy(true); setMessage('');
    try {
      const data = await api<{days: DayNote[]; fetchedAt: string; holidaysFrom: 'kasi' | 'neis'}>(`school-calendar${refresh ? '?refresh=1' : ''}`);
      const merged = mergeSchoolDays(plan.days, data.days, plan.startsOn, plan.endsOn);
      if (merged.added) onPlan({...plan, days: merged.days});
      const when = new Date(data.fetchedAt).toLocaleDateString('ko-KR');
      setMessage(`${merged.added ? `학사일정 ${merged.added}일을 넣었어요.` : '새로 넣을 날이 없어요.'}${merged.kept ? ` 선생님이 직접 넣은 ${merged.kept}일은 그대로 두었어요.` : ''} (${when} 받은 공개 자료${data.holidaysFrom === 'kasi' ? ' · 공휴일은 한국천문연구원' : ''})`);
    } catch (error) {setMessage((error as Error).message);} finally {setBusy(false);}
  }

  if (school === undefined) return null;
  return <div className="cur-school">
    <div className="cur-school-row">
      <School size={18}/>
      {school && !picking ? <>
        <strong>{school.name}</strong>
        <button className="cur-btn" disabled={busy} onClick={() => load(false)}><CalendarPlus size={16}/>학사일정 가져오기</button>
        <button className="cur-btn is-ghost" disabled={busy} onClick={() => load(true)} title="학교가 일정을 바꿨을 때만 눌러 주세요"><RefreshCw size={16}/>다시 받기</button>
        <button className="cur-btn is-ghost" onClick={() => setPicking(true)}>학교 바꾸기</button>
      </> : <form className="cur-school-search" onSubmit={event => {event.preventDefault(); search();}}>
        <label>우리 학교 찾기<input value={query} maxLength={30} onChange={event => setQuery(event.target.value)} placeholder="예: 제주북초등학교"/></label>
        <button className="cur-btn" disabled={busy || !ready || query.trim().length < 2}><Search size={16}/>찾기</button>
        {school && <button type="button" className="cur-btn is-ghost" onClick={() => {setPicking(false); setFound(null);}}>취소</button>}
      </form>}
    </div>
    {!ready && !school && <p className="cur-muted">학교 찾기는 준비 중이에요.</p>}
    {found && (found.length ? <ul className="cur-school-list">{found.map(item => <li key={`${item.atpt}_${item.code}`}><button disabled={busy} onClick={() => pick(item)}><strong>{item.name}</strong><span>{item.kind} · {item.address}</span></button></li>)}</ul> : <p className="cur-muted">찾는 학교가 없어요. 학교 이름을 정확히 넣어 주세요.</p>)}
    {message && <p className="cur-muted" role="status">{message}</p>}
    <p className="cur-school-note">나이스에 공개된 학사일정이에요. 학교 공식 안내와 다르면 날짜를 눌러 고쳐 주세요.</p>
  </div>;
}
