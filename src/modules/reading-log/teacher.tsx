'use client';
import {useCallback, useEffect, useState} from 'react';
import QRCode from 'qrcode';
import {AlertTriangle, BookMarked, Check, Copy, Download, ExternalLink, LoaderCircle, MessageCircleHeart, RefreshCw, RotateCcw, ShieldCheck, X} from 'lucide-react';
import {KIND_LABELS, STATUS_LABELS, call, daysBetween, pages, shortDate} from './client';
import type {ReadingBook, ReadingSettings, TeacherOverview, TeacherStudentDetail} from './types';
import './styles.css';

type ClassRow = {id: string; name: string; year?: number};
const errorText = (error: unknown) => error instanceof Error ? error.message : '잠시 후 다시 시도해 주세요.';

/** 독서기록장 (teacher): the class switches, the family QR, who is reading what, approvals and alerts. */
export default function ReadingTeacher() {
  const [classes, setClasses] = useState<ClassRow[] | null>(null), [classId, setClassId] = useState(''), [data, setData] = useState<TeacherOverview | null>(null);
  const [error, setError] = useState(''), [saving, setSaving] = useState(false), [student, setStudent] = useState<string>('');
  useEffect(() => {
    fetch('/api/classes', {cache: 'no-store'}).then(response => response.json()).then((value: {classes?: ClassRow[]}) => {
      const rows = (value.classes ?? []).sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.name.localeCompare(b.name, 'ko'));
      setClasses(rows); setClassId(current => current || rows[0]?.id || '');
    }).catch(() => setError('학급 목록을 불러오지 못했어요.'));
  }, []);
  const load = useCallback(async () => {if (!classId) return; setError(''); try {setData(await call<TeacherOverview>(`teacher/${classId}`));} catch (cause) {setError(errorText(cause));}}, [classId]);
  useEffect(() => {setData(null); void load();}, [load]);
  async function change(patch: Partial<ReadingSettings>) {
    if (!data) return; setSaving(true); setError('');
    try {const result = await call<{settings: ReadingSettings; shareUrl: string | null}>(`teacher/${classId}/settings`, {method: 'PATCH', body: patch}); setData({...data, settings: result.settings, shareUrl: result.shareUrl});}
    catch (cause) {setError(errorText(cause));} finally {setSaving(false);}
  }
  if (!classes) return <main className="rl-page"><div className="rl-loading">{error || <LoaderCircle className="rl-spin" size={26}/>}</div></main>;
  if (!classes.length) return <main className="rl-page"><div className="rl-empty"><BookMarked size={36}/><p>먼저 학급을 만들어 주세요.</p></div></main>;
  return <main className="rl-page rl-teacher">
    <header className="rl-head"><div><h1><BookMarked size={30}/> 독서기록장</h1><p>아이들이 자기 책장에 책을 꽂고 읽은 만큼 기록해요. 선생님이 켠 것만 아이들에게 열려요.</p></div>
      <div className="rl-head-actions"><select aria-label="학급" value={classId} onChange={event => setClassId(event.target.value)}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}{row.year ? ` (${row.year})` : ''}</option>)}</select><button className="rl-btn rl-icon" aria-label="새로 고침" onClick={() => void load()}><RefreshCw size={16}/></button></div></header>
    {error && <p className="rl-error" role="alert">{error}</p>}
    {!data ? <div className="rl-loading"><LoaderCircle className="rl-spin" size={26}/></div> : <>
      <section className="rl-switches" aria-label="켜기 설정">
        <Switch label="독서 책장 열기" hint="아이 홈 화면에 ‘나의 독서 책장’이 생겨요. 숙제로 낼 때는 꺼져 있어도 그 숙제를 받은 아이에게 열려요." on={data.settings.enabled} disabled={saving} onChange={value => void change({enabled: value})}/>
        <Switch label="독서 베리 대화" hint="책 안에서만 열리고, 그 책 이야기만 해요. 위험한 말은 베리가 답하지 않고 선생님께 알려요. 모든 대화는 아래에서 볼 수 있어요." on={data.settings.berry} disabled={saving || !data.settings.enabled} onChange={value => void change({berry: value})}>
          {data.settings.berry && <label className="rl-limit">하루 질문 수<input type="number" min={3} max={40} defaultValue={data.settings.berryDailyLimit} onBlur={event => {const value = Number(event.target.value); if (value !== data.settings.berryDailyLimit) void change({berryDailyLimit: value});}}/></label>}
        </Switch>
        <Switch label="가족 QR 공개" hint="선생님이 승인한 책만 QR 링크로 로그인 없이 보여요. 책 표지 사진과 베리 대화는 보이지 않아요." on={data.settings.share} disabled={saving || !data.settings.enabled} onChange={value => void change({share: value})}>
          {data.settings.share && data.shareUrl && <ShareQr url={data.shareUrl} className={data.className}/>}
        </Switch>
      </section>
      {data.alerts.some(alert => !alert.seen) && <section className="rl-alerts" aria-label="살펴볼 대화"><h2><AlertTriangle size={20}/> 살펴볼 대화</h2>{data.alerts.filter(alert => !alert.seen).map(alert => <div key={alert.id} className="rl-alert">
        <div><strong>{alert.studentName} · 『{alert.bookTitle}』 · {alert.reason}</strong><p>“{alert.excerpt}”</p><small>{new Date(alert.createdAt).toLocaleString('ko-KR')}</small></div>
        <div className="rl-form-actions"><button className="rl-btn rl-small" onClick={() => setStudent(alert.studentId)}>대화 보기</button><button className="rl-btn rl-small" onClick={() => void call(`teacher/${classId}/alerts/${alert.id}`, {body: {}}).then(load)}><Check size={15}/> 확인함</button></div>
      </div>)}</section>}
      {data.pending.length > 0 && <section className="rl-pending"><h2>가족 공개 신청 {data.pending.length}</h2>{data.pending.map(item => <Pending key={`${item.studentId}-${item.book.id}`} classId={classId} item={item} onDone={load}/>)}</section>}
      <section className="rl-table-wrap"><h2>우리 반 책장</h2>
        <table className="rl-table"><thead><tr><th>번호</th><th>이름</th><th>읽는 중</th><th>완독</th><th>기록</th><th>마지막 기록</th><th/></tr></thead>
          <tbody>{data.students.map(row => <tr key={row.id}><td>{row.number}</td><td>{row.name}</td><td>{row.reading}</td><td>{row.done}</td><td>{row.entries}</td><td>{row.lastWrittenAt ? shortDate(row.lastWrittenAt.slice(0, 10)) : '-'}</td><td><button className="rl-btn rl-small" onClick={() => setStudent(row.id)}>책장 보기</button></td></tr>)}</tbody></table>
      </section>
    </>}
    {student && <StudentDrawer classId={classId} studentId={student} onClose={() => setStudent('')}/>}
  </main>;
}

function Switch({label, hint, on, disabled, onChange, children}: {label: string; hint: string; on: boolean; disabled?: boolean; onChange: (value: boolean) => void; children?: React.ReactNode}) {
  return <div className={`rl-switch${on ? ' rl-on' : ''}`}><label><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={event => onChange(event.target.checked)}/><span><strong>{label}</strong><small>{hint}</small></span></label>{children}</div>;
}

function ShareQr({url, className}: {url: string; className: string}) {
  const [image, setImage] = useState(''), [copied, setCopied] = useState(false);
  useEffect(() => {QRCode.toDataURL(url, {margin: 1, width: 360}).then(setImage).catch(() => setImage(''));}, [url]);
  return <div className="rl-qr">{image && <img src={image} alt="가족 책장 QR"/>}<div><code>{url}</code><div className="rl-form-actions">
    <button className="rl-btn rl-small" onClick={() => {void navigator.clipboard.writeText(url).then(() => {setCopied(true); setTimeout(() => setCopied(false), 1500);});}}><Copy size={14}/>{copied ? '복사했어요' : '링크 복사'}</button>
    {image && <a className="rl-btn rl-small" href={image} download={`${className}-독서책장-QR.png`}><Download size={14}/> QR 저장</a>}
    <a className="rl-btn rl-small" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> 열어 보기</a></div></div></div>;
}

function Pending({classId, item, onDone}: {classId: string; item: TeacherOverview['pending'][number]; onDone: () => Promise<void>}) {
  const [feedback, setFeedback] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function act(action: 'approve' | 'revision' | 'remove') {setBusy(true); setError(''); try {await call(`teacher/${classId}/review`, {body: {studentId: item.studentId, bookId: item.book.id, action, feedback}}); await onDone();} catch (cause) {setError(errorText(cause)); setBusy(false);}}
  return <article className="rl-pending-item">
    <header>{item.book.coverUrl && <img src={item.book.coverUrl} alt=""/>}<div><strong>{item.studentName} · 『{item.book.title}』</strong><small>{item.book.coverKind === 'drawing' ? '직접 그린 표지 (가족에게 보여요)' : '책 표지 사진 (가족에게 안 보여요)'}</small></div></header>
    {item.entries.map(entry => <div key={entry.id} className="rl-print-entry"><strong>{KIND_LABELS[entry.kind]} · {shortDate(entry.date)} {pages(entry.pageFrom, entry.pageTo)}</strong><p>{entry.text}</p></div>)}
    <input className="rl-feedback" maxLength={300} value={feedback} onChange={event => setFeedback(event.target.value)} placeholder="아이에게 남길 한마디 (선택)"/>
    {error && <p className="rl-error">{error}</p>}
    <div className="rl-form-actions"><button className="rl-btn" disabled={busy} onClick={() => void act('remove')}><X size={15}/> 공개 안 함</button><button className="rl-btn" disabled={busy} onClick={() => void act('revision')}><RotateCcw size={15}/> 다시 골라 보기</button><button className="rl-btn rl-primary" disabled={busy} onClick={() => void act('approve')}><ShieldCheck size={15}/> 승인</button></div>
  </article>;
}

function StudentDrawer({classId, studentId, onClose}: {classId: string; studentId: string; onClose: () => void}) {
  const [data, setData] = useState<TeacherStudentDetail | null>(null), [error, setError] = useState(''), [open, setOpen] = useState('');
  useEffect(() => {call<TeacherStudentDetail>(`teacher/${classId}/students/${studentId}`).then(value => {setData(value); setOpen(value.books[0]?.id || '');}).catch(cause => setError(errorText(cause)));}, [classId, studentId]);
  return <div className="rl-overlay" onMouseDown={event => {if (event.target === event.currentTarget) onClose();}}><aside className="rl-drawer" role="dialog" aria-modal="true" aria-label="학생 책장">
    <header><h2>{data ? `${data.student.number}번 ${data.student.name}의 책장` : '책장'}</h2><button className="rl-icon-btn" aria-label="닫기" onClick={onClose}><X size={18}/></button></header>
    {error && <p className="rl-error">{error}</p>}
    {!data ? <div className="rl-loading"><LoaderCircle className="rl-spin" size={24}/></div> : !data.books.length ? <p className="rl-hint">아직 꽂은 책이 없어요.</p> : data.books.map(book => <DrawerBook key={book.id} book={book} open={open === book.id} onToggle={() => setOpen(open === book.id ? '' : book.id)}/>)}
  </aside></div>;
}
function DrawerBook({book, open, onToggle}: {book: TeacherStudentDetail['books'][number]; open: boolean; onToggle: () => void}) {
  const flagged = book.berry.filter(message => message.flag).length;
  return <section className="rl-drawer-book">
    <button className="rl-drawer-head" aria-expanded={open} onClick={onToggle}><BookCover book={book}/><span><strong>{book.title}</strong><small>{STATUS_LABELS[book.status]} · {shortDate(book.startedOn)}~{book.finishedOn ? `${shortDate(book.finishedOn)} (${daysBetween(book.startedOn, book.finishedOn)}일)` : ''} · 기록 {book.entries.length} · 베리 {book.berry.length}{flagged ? ` · 살펴볼 말 ${flagged}` : ''}</small></span></button>
    {open && <div className="rl-drawer-body">
      {book.entries.map(entry => <div key={entry.id} className="rl-print-entry"><strong>{KIND_LABELS[entry.kind]} · {shortDate(entry.date)} {pages(entry.pageFrom, entry.pageTo)}</strong><p>{entry.text}</p>{entry.audio?.url && <audio className="rl-audio" controls preload="none" src={entry.audio.url} aria-label="학생이 말한 원래 녹음"/>}</div>)}
      {book.berry.length > 0 && <div className="rl-chat rl-chat-review"><h3><MessageCircleHeart size={16}/> 베리와 나눈 이야기</h3>{book.berry.map(message => <div key={message.id} className={`rl-bubble rl-from-${message.role}${message.flag ? ` rl-flag-${message.flag}` : ''}`}><p>{message.text}</p>{message.flag && <small>{message.flag === 'safety' ? '도움이 필요할 수 있어 베리가 답하지 않음' : '책과 맞지 않아 되돌림'}</small>}</div>)}</div>}
    </div>}
  </section>;
}
function BookCover({book}: {book: ReadingBook}) {return book.coverUrl ? <img className="rl-mini-cover" src={book.coverUrl} alt=""/> : <span className="rl-mini-cover rl-cover-blank"/>;}
