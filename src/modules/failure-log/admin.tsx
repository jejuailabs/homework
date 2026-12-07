'use client';
import {useEffect, useState} from 'react';
import {LoaderCircle} from 'lucide-react';
import {FAILURE_RETENTION_DAYS, failureFlows, flowLabels, failureStages, failureStores, stageLabels, storeLabels, type FailureStage, type FailureStore} from './policy';
import './styles.css';

type Item = {
  id: string; created_at: string; source: string; flow: string; stage: FailureStage; code: string; message: string | null; cancelled: boolean; role: string | null;
  student_id: string | null; class_id: string | null; assignment_id: string | null; student_name: string; class_name: string;
  store: FailureStore | null; fallback: string | null; http_status: number | null; content_type: string | null; extension: string | null; size: string | number | null;
  compress: string | null; file_count: number | null; device: string | null; display_mode: string | null; user_agent: string | null;
};
type Data = {items: Item[]; byCode: {code: string; count: number; people: number}[]; ready: boolean};
const date = (value: string) => new Date(value).toLocaleString('ko-KR', {timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'});
const kstDay = (offset = 0) => new Date(Date.now() + 9 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const bytes = (value: Item['size']) => {const n = Number(value); if (!value || !Number.isFinite(n)) return ''; return n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;};
const modeLabels: Record<string, string> = {browser: '브라우저', standalone: '홈 화면 앱', 'in-app': '앱 내부 브라우저'};
const compressLabels: Record<string, string> = {compressed: '압축 성공', small: '작아서 생략', unsupported: '압축 불가 형식', 'too-large': '너무 커서 생략', 'not-smaller': '줄지 않아 원본', failed: '압축 실패→원본', timeout: '압축 시간 초과→원본', error: '압축 중 오류'};

/** Operator view: newest first, filtered by day, code, store and step. Names are looked up live, never stored in the log. */
export default function AdminFailureLog({revision = 0}: {revision?: number}) {
  const [filter, setFilter] = useState({from: kstDay(-6), to: kstDay(), code: '', store: '', flow: '', stage: '', cancelled: false});
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false), [open, setOpen] = useState('');
  useEffect(() => {
    const abort = new AbortController(), params = new URLSearchParams();
    for (const [key, value] of Object.entries(filter)) if (value && typeof value === 'string') params.set(key, value);
    if (filter.cancelled) params.set('cancelled', '1');
    setLoading(true); setError('');
    fetch('/api/failure-log/admin?' + params, {cache: 'no-store', signal: abort.signal}).then(async r => {const v = await r.json(); if (!r.ok) throw new Error(v.error || '기록을 불러오지 못했어요.'); setData(v);})
      .catch(e => {if (!abort.signal.aborted) setError(e instanceof Error ? e.message : '기록을 불러오지 못했어요.');})
      .finally(() => {if (!abort.signal.aborted) setLoading(false);});
    return () => abort.abort();
  }, [revision, filter]);
  const set = (key: keyof typeof filter, value: string | boolean) => setFilter(previous => ({...previous, [key]: value}));

  return <div className="fl-admin">
    <p className="inline-note">학생·교사 화면에서 로그인이나 숙제 올리기가 끝나지 못한 순간을 모아요. 파일 내용·파일 이름·로그인 코드는 저장하지 않아요. {FAILURE_RETENTION_DAYS}일 지난 기록은 새벽 정리 때 지워져요.</p>
    <div className="fl-filters">
      <label>시작일<input type="date" value={filter.from} onChange={e => set('from', e.target.value)}/></label>
      <label>종료일<input type="date" value={filter.to} onChange={e => set('to', e.target.value)}/></label>
      <label>구분<select value={filter.flow} onChange={e => set('flow', e.target.value)}><option value="">전체</option>{failureFlows.map(f => <option key={f} value={f}>{flowLabels[f]}</option>)}</select></label>
      <label>단계<select value={filter.stage} onChange={e => set('stage', e.target.value)}><option value="">전체</option>{failureStages.map(s => <option key={s} value={s}>{stageLabels[s]}</option>)}</select></label>
      <label>저장소<select value={filter.store} onChange={e => set('store', e.target.value)}><option value="">전체</option>{failureStores.map(s => <option key={s} value={s}>{storeLabels[s]}</option>)}</select></label>
      <label>오류 코드<select value={filter.code} onChange={e => set('code', e.target.value)}><option value="">전체</option>{filter.code && !data?.byCode.some(c => c.code === filter.code) && <option value={filter.code}>{filter.code}</option>}{data?.byCode.map(c => <option key={c.code} value={c.code}>{c.code} ({c.count})</option>)}</select></label>
      <label className="fl-check"><input type="checkbox" checked={filter.cancelled} onChange={e => set('cancelled', e.target.checked)}/>사용자 취소 포함</label>
    </div>
    {error && <p role="alert">{error}</p>}
    {!data ? <p><LoaderCircle className="spin" size={18}/> 불러오는 중</p> : !data.ready ? <p className="inline-note">기록 저장소(Supabase) 연결 설정이 없어 기록을 볼 수 없어요.</p> : <>
      {data.byCode.length > 0 && <div className="fl-codes">{data.byCode.map(c => <button type="button" key={c.code} className={filter.code === c.code ? 'active' : ''} onClick={() => set('code', filter.code === c.code ? '' : c.code)}><strong>{c.code}</strong><span>{c.count}건 · {c.people}명</span></button>)}</div>}
      <div className="fl-wrap"><table>
        <caption>최근 실패 {data.items.length}건{data.items.length >= 300 ? ' (최대 300건까지 보여요)' : ''}{loading ? ' · 새로 불러오는 중' : ''}</caption>
        <thead><tr><th>시각</th><th>누구</th><th>단계</th><th>오류</th><th>저장소</th><th>파일</th><th>기기</th></tr></thead>
        <tbody>{data.items.length ? data.items.map(i => <tr key={i.id} className={i.cancelled ? 'is-cancelled' : ''} onClick={() => setOpen(open === i.id ? '' : i.id)}>
          <td>{date(i.created_at)}{i.source === 'server' && <small>서버 확인</small>}</td>
          <td>{i.student_name || (i.role === 'teacher' ? '교사' : i.role === 'student' ? '학생' : '로그인 전')}{i.class_name && <small>{i.class_name}</small>}{open === i.id && <small className="fl-ids">{[i.class_id && `학급 ${i.class_id}`, i.student_id && `학생 ${i.student_id}`, i.assignment_id && `과제 ${i.assignment_id}`].filter(Boolean).join(' · ')}</small>}</td>
          <td>{stageLabels[i.stage] ?? i.stage}{i.cancelled && <small>사용자 취소</small>}</td>
          <td><strong>{i.code}</strong>{i.http_status && <small>HTTP {i.http_status}</small>}{i.message && <small>{i.message}</small>}</td>
          <td>{i.store ? storeLabels[i.store] : '-'}{i.fallback && <small>우회 {i.fallback === 'used' ? '사용' : '실패'}</small>}</td>
          <td>{[i.content_type || i.extension, bytes(i.size)].filter(Boolean).join(' · ') || '-'}{i.compress && <small>{compressLabels[i.compress] ?? i.compress}</small>}{i.file_count ? <small>파일 {i.file_count}개</small> : null}</td>
          <td>{i.device || '-'}{i.display_mode && <small>{modeLabels[i.display_mode] ?? i.display_mode}</small>}{open === i.id && i.user_agent && <small className="fl-ua">{i.user_agent}</small>}</td>
        </tr>) : <tr><td colSpan={7}>이 조건에 맞는 실패 기록이 없어요.</td></tr>}</tbody>
      </table></div>
      <p className="admin-scope">줄을 누르면 학급·학생·과제 번호와 전체 브라우저 정보를 볼 수 있어요. &quot;서버 확인&quot;은 업로드를 예약해 놓고 1시간 안에 끝내지 못한 건을 새벽 정리 때 찾아낸 기록이에요(시각은 학생이 시도한 시각).</p>
    </>}
  </div>;
}
