'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {LoaderCircle} from 'lucide-react';
import {reportReasonLabels, type ReportReason, type ReportStatus, type RequestStatus} from './policy';
import '@/modules/inquiry/styles.css';

type Report = {id: string; uid: string; email: string | null; reason: ReportReason; answer: string; question: string; note: string; surface: string; status: ReportStatus; createdAt: string};
type Request = {id: string; uid: string; email: string | null; displayName: string | null; surface: string; status: RequestStatus; requestedAt: string; dueAt: string};
type Data = {reports: Report[]; requests: Request[]};
const date = (value: string) => new Date(value).toLocaleString('ko-KR', {timeZone: 'Asia/Seoul'});
const place = (surface: string) => surface === 'app' ? '앱' : '웹';
const caption = {textAlign: 'left' as const, fontWeight: 700, padding: '6px 0'};

/** Operator view: account deletion requests (with their promised date) and Berry answers teachers reported. */
export default function AdminBerryAccount({revision = 0}: {revision?: number}) {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [saving, setSaving] = useState(''), [tick, setTick] = useState(0);
  useEffect(() => {
    const abort = new AbortController(); setError('');
    fetch('/api/berry/admin', {cache: 'no-store', signal: abort.signal}).then(async r => {const v = await r.json(); if (!r.ok) throw new Error(v.error || '불러오지 못했어요.'); setData(v);})
      .catch(e => {if (!abort.signal.aborted) setError(e instanceof Error ? e.message : '불러오지 못했어요.');});
    return () => abort.abort();
  }, [revision, tick]);
  async function save(kind: 'reports' | 'requests', id: string, status: string) {
    if (kind === 'requests' && status === 'done' && !confirm('이 선생님의 계정과 학급 자료를 실제로 지웠나요? 여기서는 처리 표시만 바뀝니다.')) return;
    setSaving(id);
    try {
      const r = await fetch(`/api/berry/admin/${kind}/${id}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({status})});
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || '상태를 바꾸지 못했어요.');
      setTick(n => n + 1);
    } catch (e) {setError(e instanceof Error ? e.message : '상태를 바꾸지 못했어요.');} finally {setSaving('');}
  }
  if (error && !data) return <p role="alert">{error}</p>;
  if (!data) return <p><LoaderCircle className="spin" size={18}/> 불러오는 중</p>;
  return <div className="iq-admin">
    {error && <p role="alert">{error}</p>}
    <p className="inline-note">계정 삭제 요청은 접수만 됩니다. 학생 자료가 함께 지워지므로 운영자가 삭제 도구(scripts/purge-teacher)로 지울 목록을 확인한 뒤 지웁니다. 도구를 쓰면 “처리 끝”으로 자동으로 바뀝니다. 베리 대화와 기억은 요청할 때 이미 지워졌어요.</p>
    <div className="iq-admin-wrap"><table>
      <caption style={caption}>계정 삭제 요청</caption>
      <thead><tr><th>요청 시각</th><th>선생님</th><th>처리 약속일</th><th>보낸 곳</th><th>상태</th></tr></thead>
      <tbody>{data.requests.length ? data.requests.map(r => <tr key={r.id}>
        <td>{date(r.requestedAt)}</td><td><Link href={`/admin/teachers/${r.uid}`}><strong>{r.displayName || '이름 없음'}</strong></Link><br/>{r.email}</td>
        <td>{date(r.dueAt)}</td><td>{place(r.surface)}</td>
        <td>{r.status === 'cancelled' ? '선생님이 취소함' : <select aria-label={`${r.displayName || r.email} 삭제 요청 상태`} value={r.status} disabled={saving === r.id} onChange={e => void save('requests', r.id, e.target.value)}><option value="requested">처리 전</option><option value="done">처리 끝</option></select>}</td>
      </tr>) : <tr><td colSpan={5}>받은 요청이 없어요.</td></tr>}</tbody>
    </table></div>
    <div className="iq-admin-wrap"><table>
      <caption style={caption}>신고된 베리 답변 (최근 100건 · 1년 뒤 삭제)</caption>
      <thead><tr><th>받은 시각</th><th>이유</th><th>질문</th><th>베리 답변</th><th>선생님</th><th>상태</th></tr></thead>
      <tbody>{data.reports.length ? data.reports.map(r => <tr key={r.id}>
        <td>{date(r.createdAt)}</td><td>{reportReasonLabels[r.reason] ?? r.reason}{r.note && <><br/>{r.note}</>}</td>
        <td className="iq-msg">{r.question || '-'}</td><td className="iq-msg">{r.answer}</td><td>{r.email}<br/>{place(r.surface)}</td>
        <td><select aria-label="신고 상태" value={r.status} disabled={saving === r.id} onChange={e => void save('reports', r.id, e.target.value)}><option value="new">새 신고</option><option value="done">확인함</option></select></td>
      </tr>) : <tr><td colSpan={6}>받은 신고가 없어요.</td></tr>}</tbody>
    </table></div>
  </div>;
}
