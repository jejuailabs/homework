'use client';
import {useCallback, useEffect, useState} from 'react';
import Link from 'next/link';
import {LoaderCircle} from 'lucide-react';
import TeacherSignIn from '@/components/teacher-sign-in';
import {DELETION_DAYS, type DeletionScope} from './policy';
import './styles.css';

type Account = {email: string | null; request: {requestedAt: string; dueAt: string} | null};
type State = 'checking' | 'signin' | 'student' | 'ready';
const day = (value: string) => new Date(value).toLocaleDateString('ko-KR', {timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric'});
const post = async (path: string, body: object) => {
  const res = await fetch('/api/berry/account/' + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
  return data as Account;
};

/** /account/delete: open to anyone to read; the buttons appear after the teacher signs in. */
export default function AccountDeletePage() {
  const [state, setState] = useState<State>('checking'), [account, setAccount] = useState<Account | null>(null), [scope, setScope] = useState<DeletionScope>('berry');
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('');
  const load = useCallback(async () => {
    const me = await fetch('/api/me', {cache: 'no-store'});
    if (!me.ok) {setState('signin'); return;}
    if ((await me.json()).role === 'student') {setState('student'); return;}
    const res = await fetch('/api/berry/account', {cache: 'no-store'});
    if (!res.ok) {setState('signin'); return;}
    setAccount(await res.json()); setState('ready');
  }, []);
  useEffect(() => {load().catch(() => setState('signin'));}, [load]);
  async function run(work: () => Promise<Account>, message: string) {
    setBusy(true); setError(''); setDone('');
    try {setAccount(await work()); setDone(message); setSure(false);} catch (e) {setError(e instanceof Error ? e.message : '처리하지 못했어요.');} finally {setBusy(false);}
  }
  const choice = (value: DeletionScope, title: string, text: string) => <label className={scope === value ? 'ba-choice is-on' : 'ba-choice'}>
    <input type="radio" name="scope" value={value} checked={scope === value} onChange={() => {setScope(value); setSure(false);}}/><span><strong>{title}</strong>{text}</span></label>;
  return <article className="ba-page">
    <h1>계정·데이터 삭제</h1>
    <p>베리 앱과 모두의 교실에서 쓰는 선생님 계정의 데이터를 지우는 곳이에요. 베리 앱에서는 <b>내 베리 → 계정·데이터 삭제</b>에서도 할 수 있어요.</p>
    <h2>무엇이 언제 지워지나요?</h2>
    <div className="ba-table"><table>
      <thead><tr><th>고르는 것</th><th>지워지는 것</th><th>시점</th></tr></thead>
      <tbody>
        <tr><th>베리 기록만</th><td>베리와 나눈 대화, 베리가 기억한 것, 브리핑·알림·예약한 일, 휴대폰 알림 등록, 이용 기록. 모두의 교실 연결과 앱 로그인도 끝나요.</td><td>누르는 즉시</td></tr>
        <tr><th>계정 전체</th><td>위 내용에 더해 선생님 계정과 학급, 학생 등록 정보, 숙제·작품·기록과 올린 파일</td><td>베리 기록은 즉시, 나머지는 {DELETION_DAYS}일 안에 운영자가 확인한 뒤</td></tr>
      </tbody>
    </table></div>
    <p>베리에게 붙여 보낸 파일은 모두의 교실에 보관되므로 계정 전체를 지울 때 함께 지워져요. 지운 자료는 되돌릴 수 없어요.</p>
    <section className="ba-box" aria-live="polite">
      {state === 'checking' && <p><LoaderCircle className="spin" size={18}/> 확인하고 있어요…</p>}
      {state === 'student' && <p>학생 계정은 담임 선생님이 관리해요. 지우고 싶다면 선생님께 말씀해 주세요.</p>}
      {state === 'signin' && <><p>본인 확인을 위해 지우려는 선생님 계정으로 로그인해 주세요.</p><TeacherSignIn onDone={load}/></>}
      {state === 'ready' && account && <>
        <p><b>{account.email}</b> 계정으로 로그인했어요.</p>
        {done && <p className="ba-done" role="status">{done}</p>}
        {account.request ? <>
          <p>계정 전체 삭제를 요청하셨어요. <b>{day(account.request.dueAt)}</b>까지 처리해요. 그 전에는 취소할 수 있고, 이미 지운 베리 기록은 돌아오지 않아요.</p>
          <button type="button" className="button" disabled={busy} onClick={() => void run(() => post('cancel', {}), '계정 삭제 요청을 취소했어요.')}>삭제 요청 취소</button>
        </> : <>
          <fieldset className="ba-choices"><legend>무엇을 지울까요?</legend>
            {choice('berry', '베리 기록만 지우기', '학급과 숙제는 그대로 남아요.')}
            {choice('all', '계정 전체 삭제 요청', '우리 반 학생의 숙제와 작품도 함께 사라져요. 필요한 자료는 먼저 내려받아 주세요.')}
          </fieldset>
          <label className="ba-sure"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)}/>{scope === 'all' ? '학생 자료까지 지워지고 되돌릴 수 없다는 것을 확인했어요.' : '베리 기록은 되돌릴 수 없다는 것을 확인했어요.'}</label>
          <button type="button" className="button ba-danger" disabled={!sure || busy} onClick={() => void run(() => post('delete', {scope, confirm: true}), scope === 'all' ? '베리 기록을 지우고 계정 삭제 요청을 받았어요.' : '베리 기록을 모두 지웠어요.')}>{busy && <LoaderCircle className="spin" size={16}/>}{scope === 'all' ? '계정 전체 삭제 요청' : '베리 기록 지우기'}</button>
        </>}
      </>}
      {error && <p className="ba-error" role="alert">{error}</p>}
    </section>
    <p>로그인할 수 없거나 궁금한 점이 있으면 <Link href="/contact">문의하기</Link>로 알려 주세요. 자세한 내용은 <Link href="/privacy">개인정보처리방침</Link>에 있어요.</p>
  </article>;
}
