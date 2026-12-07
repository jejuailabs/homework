'use client';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {ArrowLeft, BookMarked, BookOpen, Bookmark, Camera, Check, Download, Flag, LoaderCircle, MessageCircleHeart, Mic, Pencil, Square, Plus, Printer, Quote, Send, Share2, Sparkles, Trash2, Wand2, X} from 'lucide-react';
import {ENTRY_KINDS, LIMITS, POSTCARD_STYLES, homeworkText, seoulToday} from './policy';
import {KIND_HINTS, KIND_LABELS, ReadingError, STATUS_LABELS, call, daysBetween, pages, shortDate, spineColor, uploadCover} from './client';
import {POSTCARD_THEMES, drawPostcard} from './postcard';
import type {BerryMessage, BookResponse, BookStatus, EntryKind, PostcardStyle, ReadingBook, ReadingEntry, ReadingHomework, ReadingQuote, ShelfResponse} from './types';
import {micProblemText, useRecorder, type Take} from '@/modules/speech-studio/recorder';
import {sendUpload, type UploadTransfer} from '@/lib/upload-transfer';
import './styles.css';

type View = {name: 'shelf'} | {name: 'book'; id: string} | {name: 'quotes'} | {name: 'export'};
type Filter = 'all' | BookStatus;
const errorText = (error: unknown) => error instanceof Error ? error.message : '잠시 후 다시 시도해 주세요.';

/** 나의 독서 책장: the child's own shelf. Open only when the teacher turned it on or gave a reading homework. */
export default function ReadingShelf() {
  const params = useSearchParams(), homeworkId = params.get('homework') || '';
  const [shelf, setShelf] = useState<ShelfResponse | null>(null), [error, setError] = useState(''), [closed, setClosed] = useState(false);
  const [view, setView] = useState<View>({name: 'shelf'}), [filter, setFilter] = useState<Filter>('all'), [adding, setAdding] = useState(false);
  const [fixing, setFixing] = useState<{book: ReadingBook; remove: boolean} | null>(null);
  const load = useCallback(async () => {
    try {setShelf(await call<ShelfResponse>('shelf')); setError('');}
    catch (cause) {if (cause instanceof ReadingError && cause.code === 'READING_OFF') setClosed(true); else setError(errorText(cause));}
  }, []);
  useEffect(() => {void load();}, [load]);
  useEffect(() => {window.scrollTo({top: 0});}, [view]);
  const homework = shelf?.homework.find(task => task.id === homeworkId) ?? null;

  if (closed) return <main className="rl-page"><div className="rl-empty"><BookOpen size={40}/><h1>아직 닫혀 있는 책장이에요</h1><p>선생님이 독서 책장을 열어 주시면 여기에서 책을 꽂고 기록할 수 있어요.</p><Link className="rl-btn" href="/student">교실로 돌아가기</Link></div></main>;
  if (!shelf) return <main className="rl-page"><div className="rl-loading" role="status">{error ? <><p>{error}</p><button className="rl-btn" onClick={() => void load()}>다시 불러오기</button></> : <><LoaderCircle className="rl-spin" size={28}/> 책장을 펼치는 중…</>}</div></main>;
  if (view.name === 'book') return <BookView id={view.id} homework={homework} onBack={() => {setView({name: 'shelf'}); void load();}}/>;
  if (view.name === 'quotes') return <QuotesView onBack={() => setView({name: 'shelf'})}/>;
  if (view.name === 'export') return <ExportView books={shelf.books} name={shelf.studentName} onBack={() => setView({name: 'shelf'})}/>;

  const shown = shelf.books.filter(book => filter === 'all' || book.status === filter);
  return <main className="rl-page">
    <header className="rl-head">
      <div><span className="rl-eyebrow">{shelf.studentName}의</span><h1><BookMarked size={30}/> 나의 독서 책장</h1><p>읽기 시작한 책을 꽂고, 읽은 만큼 기록해요.</p></div>
      <div className="rl-head-actions">
        <button className="rl-btn rl-primary" onClick={() => setAdding(true)}><Plus size={18}/> 새 책 꽂기</button>
        <button className="rl-btn" onClick={() => setView({name: 'quotes'})}><Quote size={17}/> 나의 문장 모음</button>
        <button className="rl-btn" onClick={() => setView({name: 'export'})} disabled={!shelf.books.length}><Printer size={17}/> 내보내기</button>
      </div>
    </header>
    {shelf.homework.filter(task => !task.submitted || task.status === 'revision').map(task => <HomeworkBanner key={task.id} task={task} active={task.id === homeworkId}/>)}
    <Stats books={shelf.books}/>
    <nav className="rl-filters" aria-label="책 고르기">{(['all', 'reading', 'done', 'paused'] as Filter[]).map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? `전체 ${shelf.books.length}` : `${STATUS_LABELS[value]} ${shelf.books.filter(book => book.status === value).length}`}</button>)}</nav>
    {shown.length ? <ul className="rl-shelf">{shown.map(book => <li key={book.id} className="rl-shelf-item"><button className="rl-book" onClick={() => setView({name: 'book', id: book.id})}>
      <Cover book={book}/>
      <span className="rl-book-title">{book.title}</span>
      <span className={`rl-status rl-status-${book.status}`}>{book.status === 'done' && <Check size={13}/>}{STATUS_LABELS[book.status]}</span>
      {book.totalPages ? <span className="rl-book-pages"><span className="rl-progress"><span style={{width: `${Math.min(100, Math.round(book.lastPage / book.totalPages * 100))}%`}}/></span><small>{book.lastPage}/{book.totalPages}쪽</small></span> : null}
    </button>
    <div className="rl-book-tools">
      <button className="rl-icon-btn" aria-label={`『${book.title}』 정보 고치기`} title="책 정보 고치기" onClick={() => setFixing({book, remove: false})}><Pencil size={15}/></button>
      <button className="rl-icon-btn" aria-label={`『${book.title}』 책장에서 빼기`} title="책장에서 빼기" onClick={() => setFixing({book, remove: true})}><Trash2 size={15}/></button>
    </div></li>)}</ul>
      : <div className="rl-empty rl-empty-small"><BookOpen size={34}/><p>{shelf.books.length ? '이 칸에는 아직 책이 없어요.' : '첫 책을 꽂아 볼까요? 표지를 찍으면 책장에 예쁘게 꽂혀요.'}</p></div>}
    {fixing && <EditBook book={fixing.book} startRemoving={fixing.remove} onClose={() => setFixing(null)} onSaved={() => {setFixing(null); void load();}} onDeleted={() => {setFixing(null); void load();}}/>}
    {adding && <AddBook onClose={() => setAdding(false)} onAdded={book => {setAdding(false); setView({name: 'book', id: book.id});}}/>}
  </main>;
}

function Cover({book, large}: {book: Pick<ReadingBook, 'title' | 'coverUrl'>; large?: boolean}) {
  return book.coverUrl ? <img className={`rl-cover${large ? ' rl-cover-large' : ''}`} src={book.coverUrl} alt="" loading="lazy"/>
    : <span className={`rl-cover rl-cover-blank${large ? ' rl-cover-large' : ''}`} style={{background: spineColor(book.title)}}><span>{book.title}</span></span>;
}

function HomeworkBanner({task, active}: {task: ReadingHomework; active: boolean}) {
  return <div className={`rl-homework${active ? ' rl-homework-active' : ''}`}><Flag size={18}/><div><strong>독서기록 숙제 · {task.title}</strong><span>{task.status === 'revision' ? '선생님이 다시 해 보자고 하셨어요. ' : ''}책을 열고 “이 책으로 숙제 내기”를 눌러요.{task.dueAt ? ` (${shortDate(task.dueAt.slice(0, 10))}까지)` : ''}</span></div>{!active && <Link className="rl-btn rl-small" href={`/student/reading?homework=${task.id}`}>이 숙제 하기</Link>}</div>;
}

function Stats({books}: {books: ReadingBook[]}) {
  const today = seoulToday(), month = today.slice(0, 7), year = today.slice(0, 4);
  const done = books.filter(book => book.status === 'done' && book.finishedOn);
  const avg = done.length ? Math.round(done.reduce((sum, book) => sum + daysBetween(book.startedOn, book.finishedOn!), 0) / done.length) : 0;
  return <section className="rl-stats" aria-label="독서 기록 요약">
    <div><strong>{books.filter(book => book.startedOn.startsWith(month)).length}</strong><span>이번 달 시작</span></div>
    <div><strong>{done.filter(book => book.finishedOn!.startsWith(month)).length}</strong><span>이번 달 완독</span></div>
    <div><strong>{done.filter(book => book.finishedOn!.startsWith(year)).length}</strong><span>올해 완독</span></div>
    <div><strong>{avg ? `${avg}일` : '-'}</strong><span>한 권 평균</span></div>
  </section>;
}

function AddBook({onClose, onAdded}: {onClose: () => void; onAdded: (book: ReadingBook) => void}) {
  const [title, setTitle] = useState(''), [author, setAuthor] = useState(''), [total, setTotal] = useState(''), [startedOn, setStartedOn] = useState(seoulToday());
  const [file, setFile] = useState<File | null>(null), [kind, setKind] = useState<'photo' | 'drawing'>('photo'), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const preview = useMemo(() => file ? URL.createObjectURL(file) : '', [file]);
  useEffect(() => () => {if (preview) URL.revokeObjectURL(preview);}, [preview]);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError(''); setBusy('책을 꽂는 중…');
    try {
      let {book} = await call<{book: ReadingBook}>('books', {body: {title, author, totalPages: total || null, startedOn}});
      if (file) {
        setBusy('표지를 올리는 중…');
        try {book = await uploadCover(book.id, file, kind, value => setBusy(`표지를 올리는 중… ${Math.round(value * 100)}%`));}
        catch (cause) {setError(`책은 꽂았지만 표지는 못 올렸어요: ${errorText(cause)}`);}
      }
      onAdded(book);
    } catch (cause) {setError(errorText(cause)); setBusy('');}
  }
  return <Dialog title="새 책 꽂기" onClose={onClose} busy={!!busy}>
    <form className="rl-form" onSubmit={submit}>
      <label className="rl-cover-pick">{preview ? <img src={preview} alt="고른 표지"/> : <span><Camera size={30}/>표지 찍기 · 고르기</span>}
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => setFile(event.target.files?.[0] ?? null)} disabled={!!busy}/></label>
      {file && <fieldset className="rl-chips"><legend>어떤 표지예요?</legend>
        <button type="button" aria-pressed={kind === 'photo'} onClick={() => setKind('photo')}>책 표지 사진</button>
        <button type="button" aria-pressed={kind === 'drawing'} onClick={() => setKind('drawing')}>내가 그린 표지</button>
        <small>책 표지 사진은 나와 선생님만 봐요. 가족에게 보여 줄 때는 내가 그린 표지만 보여요.</small></fieldset>}
      <label>책 제목<input required maxLength={LIMITS.title} value={title} onChange={event => setTitle(event.target.value)} placeholder="예) 마당을 나온 암탉"/></label>
      <div className="rl-row"><label>지은이<input maxLength={LIMITS.author} value={author} onChange={event => setAuthor(event.target.value)} placeholder="몰라도 괜찮아요"/></label>
        <label>전체 쪽수<input inputMode="numeric" value={total} onChange={event => setTotal(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="예) 196"/></label></div>
      <label>읽기 시작한 날<input type="date" max={seoulToday()} value={startedOn} onChange={event => setStartedOn(event.target.value)}/></label>
      {error && <p className="rl-error" role="alert">{error}</p>}
      <button className="rl-btn rl-primary rl-wide" disabled={!!busy || !title.trim()}>{busy ? <><LoaderCircle className="rl-spin" size={18}/>{busy}</> : <><BookOpen size={18}/> 책장에 꽂기</>}</button>
    </form>
  </Dialog>;
}

const VOICE_SECONDS = 120;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

type Tab = 'entries' | 'bookmarks' | 'quotes' | 'berry' | 'share';
function BookView({id, homework, onBack}: {id: string; homework: ReadingHomework | null; onBack: () => void}) {
  const [data, setData] = useState<BookResponse | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('entries');
  const [draft, setDraft] = useState(''), [handing, setHanding] = useState(false), [editing, setEditing] = useState<'edit' | 'remove' | null>(null);
  const load = useCallback(async () => {try {setData(await call<BookResponse>(`books/${id}`)); setError('');} catch (cause) {setError(errorText(cause));}}, [id]);
  useEffect(() => {void load();}, [load]);
  if (!data) return <main className="rl-page"><button className="rl-back" onClick={onBack}><ArrowLeft size={17}/> 책장</button><div className="rl-loading">{error || <><LoaderCircle className="rl-spin" size={26}/> 책을 펼치는 중…</>}</div></main>;
  const {book, entries, settings} = data, last = entries[0];
  const patch = (next: Partial<BookResponse>) => setData(current => current ? {...current, ...next} : current);
  async function setStatus(status: BookStatus) {
    try {const result = await call<{book: ReadingBook}>(`books/${book.id}`, {method: 'PATCH', body: {status}}); patch({book: result.book});} catch (cause) {setError(errorText(cause));}
  }
  const tabs: [Tab, string, number?][] = [['entries', '기록', entries.length], ['bookmarks', '책갈피', book.bookmarks.length], ['quotes', '문장', data.quotes.length], ...(settings.berry ? [['berry', '베리와 이야기'] as [Tab, string]] : []), ...(settings.share ? [['share', '가족에게 보여 주기'] as [Tab, string]] : [])];
  return <main className="rl-page">
    <button className="rl-back" onClick={onBack}><ArrowLeft size={17}/> 책장</button>
    <section className="rl-book-head">
      <Cover book={book} large/>
      <div className="rl-book-info">
        <span className={`rl-status rl-status-${book.status}`}>{STATUS_LABELS[book.status]}</span>
        <h1>{book.title}</h1>{book.author && <p className="rl-author">{book.author}</p>}
        <p className="rl-dates">{shortDate(book.startedOn)}에 시작{book.status === 'done' && book.finishedOn ? ` · ${shortDate(book.finishedOn)}에 다 읽음 · ${daysBetween(book.startedOn, book.finishedOn)}일 동안 읽었어요` : ` · ${daysBetween(book.startedOn, seoulToday())}일째`}</p>
        {book.totalPages ? <div className="rl-progress-line"><span className="rl-progress"><span style={{width: `${Math.min(100, Math.round(book.lastPage / book.totalPages * 100))}%`}}/></span><small>{book.lastPage}/{book.totalPages}쪽</small></div> : book.lastPage ? <small>{book.lastPage}쪽까지 기록했어요</small> : null}
        <div className="rl-status-actions">
          {book.status !== 'done' && <button className="rl-btn rl-stamp" onClick={() => void setStatus('done')}><Check size={17}/> 다 읽었어요!</button>}
          {book.status === 'reading' && <button className="rl-btn" onClick={() => void setStatus('paused')}>잠깐 쉬기</button>}
          {book.status !== 'reading' && <button className="rl-btn" onClick={() => void setStatus('reading')}>다시 읽기</button>}
          <button className="rl-btn" onClick={() => setEditing('edit')}><Pencil size={16}/> 책 고치기</button>
          <button className="rl-btn rl-btn-quiet" onClick={() => setEditing('remove')}><Trash2 size={16}/> 책장에서 빼기</button>
        </div>
        {book.status === 'done' && <div className="rl-done-stamp" aria-hidden="true">완독</div>}
      </div>
    </section>
    {homework && (!homework.submitted || homework.status === 'revision') && <div className="rl-homework rl-homework-active"><Flag size={18}/><div><strong>{homework.title}</strong><span>이 책의 기록을 골라 숙제로 낼 수 있어요.</span></div><button className="rl-btn rl-primary rl-small" disabled={!entries.length} onClick={() => setHanding(true)}>이 책으로 숙제 내기</button></div>}
    {last && <div className="rl-recall"><Sparkles size={18}/><div><strong>지난번 기록 · {shortDate(last.date)} {pages(last.pageFrom, last.pageTo)}</strong><p>{last.text.length > 120 ? `${last.text.slice(0, 120)}…` : last.text}</p></div></div>}
    {error && <p className="rl-error" role="alert">{error}</p>}
    <nav className="rl-tabs" role="tablist">{tabs.map(([value, label, count]) => <button key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)}>{label}{count ? <span>{count}</span> : null}</button>)}</nav>
    {tab === 'entries' && <Entries book={book} entries={entries} draft={draft} onDraftUsed={() => setDraft('')} onChange={(nextEntries, nextBook) => patch({entries: nextEntries, ...(nextBook ? {book: nextBook} : {})})} reload={load}/>}
    {tab === 'bookmarks' && <Bookmarks book={book} onChange={marks => patch({book: {...book, bookmarks: marks}})}/>}
    {tab === 'quotes' && <BookQuotes book={book} quotes={data.quotes} onChange={quotes => patch({quotes})}/>}
    {tab === 'berry' && <BerryTalk book={book} messages={data.berry} left={data.berryLeft} onChange={(berry, berryLeft) => patch({berry, berryLeft})} onKeep={text => {setDraft(text); setTab('entries');}}/>}
    {tab === 'share' && <ShareBook book={book} entries={entries} onChange={next => patch({book: next})}/>}
    {handing && homework && <HandIn homework={homework} book={book} entries={entries} onClose={() => setHanding(false)}/>}
    {editing && <EditBook book={book} startRemoving={editing === 'remove'} onClose={() => setEditing(null)} onSaved={next => {patch({book: next}); setEditing(null);}} onDeleted={onBack}/>}
  </main>;
}

function EditBook({book, startRemoving = false, onClose, onSaved, onDeleted}: {book: ReadingBook; startRemoving?: boolean; onClose: () => void; onSaved: (book: ReadingBook) => void; onDeleted: () => void}) {
  const [title, setTitle] = useState(book.title), [author, setAuthor] = useState(book.author), [total, setTotal] = useState(book.totalPages ? String(book.totalPages) : '');
  const [file, setFile] = useState<File | null>(null), [kind, setKind] = useState(book.coverKind), [busy, setBusy] = useState(''), [error, setError] = useState(''), [confirm, setConfirm] = useState(startRemoving);
  const [startedOn, setStartedOn] = useState(book.startedOn);
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy('저장하는 중…'); setError('');
    try {
      let next = (await call<{book: ReadingBook}>(`books/${book.id}`, {method: 'PATCH', body: {title, author, totalPages: total || null, ...(startedOn !== book.startedOn ? {startedOn} : {})}})).book;
      if (file) next = await uploadCover(book.id, file, kind, value => setBusy(`표지를 올리는 중… ${Math.round(value * 100)}%`));
      onSaved(next);
    } catch (cause) {setError(errorText(cause)); setBusy('');}
  }
  async function remove() {setBusy('지우는 중…'); try {await call(`books/${book.id}`, {method: 'DELETE'}); onDeleted();} catch (cause) {setError(errorText(cause)); setBusy('');}}
  if (startRemoving) return <Dialog title="책장에서 빼기" onClose={onClose} busy={!!busy}><div className="rl-confirm">
    <p><strong>『{book.title}』</strong>을(를) 책장에서 뺄까요?</p><p>이 책에 남긴 기록·문장·책갈피도 모두 지워지고, 되돌릴 수 없어요. 이미 낸 숙제는 그대로 남아요.</p>
    {error && <p className="rl-error" role="alert">{error}</p>}
    <div className="rl-form-actions"><button type="button" className="rl-btn" disabled={!!busy} onClick={onClose}>그만두기</button><button type="button" className="rl-btn rl-danger" disabled={!!busy} onClick={() => void remove()}>{busy ? <LoaderCircle className="rl-spin" size={16}/> : <Trash2 size={16}/>} {busy || '정말 빼기'}</button></div>
  </div></Dialog>;
  return <Dialog title="책 정보 고치기" onClose={onClose} busy={!!busy}><form className="rl-form" onSubmit={save}>
    <label>책 제목<input required maxLength={LIMITS.title} value={title} onChange={event => setTitle(event.target.value)}/></label>
    <div className="rl-row"><label>지은이<input maxLength={LIMITS.author} value={author} onChange={event => setAuthor(event.target.value)}/></label><label>전체 쪽수<input inputMode="numeric" value={total} onChange={event => setTotal(event.target.value.replace(/\D/g, '').slice(0, 4))}/></label></div>
    <label>읽기 시작한 날<input type="date" required max={seoulToday()} value={startedOn} onChange={event => setStartedOn(event.target.value)}/></label>
    <label className="rl-file">표지 바꾸기<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => setFile(event.target.files?.[0] ?? null)}/></label>
    {file && <fieldset className="rl-chips"><legend>어떤 표지예요?</legend><button type="button" aria-pressed={kind === 'photo'} onClick={() => setKind('photo')}>책 표지 사진</button><button type="button" aria-pressed={kind === 'drawing'} onClick={() => setKind('drawing')}>내가 그린 표지</button></fieldset>}
    {error && <p className="rl-error" role="alert">{error}</p>}
    <button className="rl-btn rl-primary rl-wide" disabled={!!busy}>{busy || '저장하기'}</button>
    {confirm ? <div className="rl-confirm"><p>이 책과 기록·문장·책갈피가 모두 지워져요. 되돌릴 수 없어요.</p><button type="button" className="rl-btn" onClick={() => setConfirm(false)}>그만두기</button><button type="button" className="rl-btn rl-danger" disabled={!!busy} onClick={() => void remove()}><Trash2 size={16}/> 정말 지우기</button></div>
      : <button type="button" className="rl-link-danger" onClick={() => setConfirm(true)}>책장에서 이 책 빼기</button>}
  </form></Dialog>;
}

function Entries({book, entries, draft, onDraftUsed, onChange, reload}: {book: ReadingBook; entries: ReadingEntry[]; draft: string; onDraftUsed: () => void; onChange: (entries: ReadingEntry[], book?: ReadingBook) => void; reload: () => Promise<void>}) {
  const [kind, setKind] = useState<EntryKind>('feeling'), [text, setText] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [date, setDate] = useState(seoulToday());
  const [editing, setEditing] = useState<ReadingEntry | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [voice, setVoice] = useState<{id: string; url: string; seconds: number} | null>(null), [voiceBusy, setVoiceBusy] = useState(''), [removeAudio, setRemoveAudio] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const recorder = useRecorder(take => void keepVoice(take), VOICE_SECONDS);
  /** The recording goes straight to storage, then the server writes down what it heard into the text box. */
  async function keepVoice(take: Take) {
    setError(''); setVoiceBusy('녹음을 올리는 중…');
    let uploadId = '';
    try {
      const transfer = await call<UploadTransfer & {uploadId: string}>(`books/${book.id}/voice`, {body: {size: take.wav.length}});
      await sendUpload(transfer, new File([Uint8Array.from(take.wav)], 'reading.wav', {type: 'audio/wav'}), value => setVoiceBusy(`녹음을 올리는 중… ${Math.round(value * 100)}%`));
      uploadId = transfer.uploadId;
      setVoice(current => {if (current) URL.revokeObjectURL(current.url); return {id: uploadId, url: take.url, seconds: take.seconds};});
      setVoiceBusy('말한 내용을 글로 옮기는 중…');
      const heard = await call<{text: string}>(`books/${book.id}/voice/${uploadId}/transcribe`, {body: {}});
      if (heard.text) {setText(current => current.trim() ? `${current}\n${heard.text}` : heard.text); box.current?.focus();}
      else setError('말소리를 잘 알아듣지 못했어요. 녹음은 남아 있으니 글은 직접 적어도 돼요.');
    } catch (cause) {
      if (!uploadId) URL.revokeObjectURL(take.url);
      setError(uploadId ? `녹음은 남았지만 글로 옮기지 못했어요. 직접 적어 주세요. (${errorText(cause)})` : errorText(cause));
    } finally {setVoiceBusy('');}
  }
  function dropVoice() {setVoice(current => {if (current) URL.revokeObjectURL(current.url); return null;});}
  useEffect(() => {if (draft) {setText(current => current ? `${current}\n${draft}` : draft); onDraftUsed(); box.current?.focus();}}, [draft, onDraftUsed]);
  function startEdit(entry: ReadingEntry) {dropVoice(); setRemoveAudio(false); setEditing(entry); setKind(entry.kind); setText(entry.text); setFrom(entry.pageFrom ? String(entry.pageFrom) : ''); setTo(entry.pageTo ? String(entry.pageTo) : ''); setDate(entry.date); box.current?.focus();}
  function reset() {dropVoice(); setRemoveAudio(false); setEditing(null); setText(''); setFrom(to || from); setTo(''); setDate(seoulToday());}
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = {kind, text, pageFrom: from || null, pageTo: to || null, date, ...(voice ? {audioId: voice.id} : {}), ...(removeAudio ? {removeAudio: true} : {})};
      if (editing) {const {entry} = await call<{entry: ReadingEntry}>(`books/${book.id}/entries/${editing.id}`, {method: 'PATCH', body}); onChange(entries.map(item => item.id === entry.id ? entry : item));}
      else {await call(`books/${book.id}/entries`, {body}); await reload();}
      reset();
    } catch (cause) {setError(errorText(cause));} finally {setBusy(false);}
  }
  async function remove(entry: ReadingEntry) {
    if (!window.confirm('이 기록을 지울까요? 되돌릴 수 없어요.')) return;
    try {await call(`books/${book.id}/entries/${entry.id}`, {method: 'DELETE'}); onChange(entries.filter(item => item.id !== entry.id));} catch (cause) {setError(errorText(cause));}
  }
  return <section className="rl-panel">
    <form className="rl-form rl-entry-form" onSubmit={save}>
      <div className="rl-kinds" role="radiogroup" aria-label="기록 종류">{ENTRY_KINDS.map(value => <button type="button" role="radio" aria-checked={kind === value} aria-label={`${KIND_LABELS[value]}: ${KIND_HINTS[value]}`} key={value} onClick={() => setKind(value)}><strong>{KIND_LABELS[value]}</strong><small>{KIND_HINTS[value]}</small></button>)}</div>
      <div className="rl-voice">
        {recorder.state === 'recording'
          ? <button type="button" className="rl-btn rl-rec" onClick={() => recorder.stop()}><Square size={15}/> 녹음 멈추기 <span className="rl-rec-time">{clock(recorder.seconds)} / {clock(VOICE_SECONDS)}</span><span className="rl-rec-level" style={{transform: `scaleY(${0.25 + recorder.level * 0.75})`}}/></button>
          : <button type="button" className="rl-btn" disabled={busy || !!voiceBusy || recorder.state !== 'idle'} onClick={() => void recorder.start()}>{recorder.state === 'idle' ? <Mic size={17}/> : <LoaderCircle className="rl-spin" size={17}/>} {voice || (editing?.audio && !removeAudio) ? '다시 녹음하기' : '말로 기록하기'}</button>}
        {voiceBusy && <span className="rl-voice-busy"><LoaderCircle className="rl-spin" size={15}/> {voiceBusy}</span>}
        {voice ? <span className="rl-voice-take"><audio controls src={voice.url}/><button type="button" className="rl-icon-btn" aria-label="녹음 빼기" onClick={dropVoice}><X size={15}/></button></span>
          : editing?.audio?.url && !removeAudio ? <span className="rl-voice-take"><audio controls preload="none" src={editing.audio.url}/><button type="button" className="rl-icon-btn" aria-label="녹음 빼기" onClick={() => setRemoveAudio(true)}><X size={15}/></button></span> : null}
        <small>말하면 글로 옮겨 적어 줘요. 2분까지 녹음할 수 있고, 내 목소리는 나와 선생님만 들어요.</small>
        {recorder.problem && <p className="rl-error" role="alert"><strong>{micProblemText[recorder.problem].title}</strong><br/>{micProblemText[recorder.problem].steps[0]}</p>}
        {recorder.error && <p className="rl-error" role="alert">{recorder.error}</p>}
      </div>
      <div className="rl-row rl-pages"><label>몇 쪽부터<input inputMode="numeric" value={from} onChange={event => setFrom(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder={book.lastPage ? `예) ${book.lastPage + 1}` : '예) 1'}/></label><label>몇 쪽까지<input inputMode="numeric" value={to} onChange={event => setTo(event.target.value.replace(/\D/g, '').slice(0, 4))}/></label><label>날짜<input type="date" max={seoulToday()} value={date} onChange={event => setDate(event.target.value)}/></label></div>
      <label className="rl-text">{KIND_HINTS[kind]}<textarea ref={box} rows={5} maxLength={LIMITS.entryText} value={text} onChange={event => setText(event.target.value)} placeholder={kind === 'explain' ? '이 부분을 친구에게 설명한다면?' : kind === 'imagine' ? '내가 주인공이라면 어떻게 했을까?' : '자유롭게 적어 봐요'}/><small>{text.length}/{LIMITS.entryText}</small></label>
      {error && <p className="rl-error" role="alert">{error}</p>}
      <div className="rl-form-actions">{editing && <button type="button" className="rl-btn" onClick={reset}>그만 고치기</button>}<button className="rl-btn rl-primary" disabled={busy || !!voiceBusy || recorder.state !== 'idle' || (!text.trim() && !voice)}>{busy ? <LoaderCircle className="rl-spin" size={17}/> : <Check size={17}/>} {editing ? '고친 기록 저장' : '기록 남기기'}</button></div>
    </form>
    {entries.length ? <ol className="rl-entries">{entries.map(entry => <li key={entry.id} className={`rl-entry rl-entry-${entry.kind}`}>
      <div className="rl-entry-meta"><span className="rl-kind">{KIND_LABELS[entry.kind]}</span><span>{shortDate(entry.date)}</span>{entry.pageFrom && <span>{pages(entry.pageFrom, entry.pageTo)}</span>}{book.exhibit.entryIds.includes(entry.id) && book.exhibit.state !== 'none' && <span className="rl-shared-tag">가족 공개용</span>}</div>
      <p>{entry.text}</p>
      {entry.audio?.url && <audio className="rl-audio" controls preload="none" src={entry.audio.url} aria-label="내가 말한 원래 녹음"/>}
      <div className="rl-entry-actions"><button className="rl-icon-btn" aria-label="기록 고치기" onClick={() => startEdit(entry)}><Pencil size={15}/></button><button className="rl-icon-btn" aria-label="기록 지우기" onClick={() => void remove(entry)}><Trash2 size={15}/></button></div>
    </li>)}</ol> : <p className="rl-hint">오늘 읽은 부분을 첫 기록으로 남겨 봐요.</p>}
  </section>;
}

function Bookmarks({book, onChange}: {book: ReadingBook; onChange: (marks: ReadingBook['bookmarks']) => void}) {
  const [page, setPage] = useState(book.lastPage ? String(book.lastPage) : ''), [note, setNote] = useState(''), [error, setError] = useState('');
  async function add(event: React.FormEvent) {
    event.preventDefault(); setError('');
    try {const result = await call<{bookmarks: ReadingBook['bookmarks']}>(`books/${book.id}/bookmarks`, {body: {page, note}}); onChange(result.bookmarks); setNote('');} catch (cause) {setError(errorText(cause));}
  }
  async function remove(at: number) {try {onChange((await call<{bookmarks: ReadingBook['bookmarks']}>(`books/${book.id}/bookmarks/${at}`, {method: 'DELETE'})).bookmarks);} catch (cause) {setError(errorText(cause));}}
  return <section className="rl-panel">
    <form className="rl-form rl-inline" onSubmit={add}><label>쪽<input inputMode="numeric" required value={page} onChange={event => setPage(event.target.value.replace(/\D/g, '').slice(0, 4))}/></label><label className="rl-grow">메모<input maxLength={LIMITS.bookmarkNote} value={note} onChange={event => setNote(event.target.value)} placeholder="왜 여기에 꽂아 둘까요?"/></label><button className="rl-btn rl-primary"><Bookmark size={16}/> 꽂기</button></form>
    {error && <p className="rl-error" role="alert">{error}</p>}
    {book.bookmarks.length ? <ul className="rl-bookmarks">{book.bookmarks.map(mark => <li key={mark.page}><span className="rl-ribbon">{mark.page}쪽</span><p>{mark.note || '책갈피'}</p><button className="rl-icon-btn" aria-label={`${mark.page}쪽 책갈피 빼기`} onClick={() => void remove(mark.page)}><X size={15}/></button></li>)}</ul> : <p className="rl-hint">다시 보고 싶은 쪽에 책갈피를 꽂아 둬요.</p>}
  </section>;
}

function BookQuotes({book, quotes, onChange}: {book: ReadingBook; quotes: ReadingQuote[]; onChange: (quotes: ReadingQuote[]) => void}) {
  const [text, setText] = useState(''), [page, setPage] = useState(''), [note, setNote] = useState(''), [style, setStyle] = useState<PostcardStyle>('sunny'), [error, setError] = useState(''), [card, setCard] = useState<ReadingQuote | null>(null);
  async function add(event: React.FormEvent) {
    event.preventDefault(); setError('');
    try {const {quote} = await call<{quote: ReadingQuote}>(`books/${book.id}/quotes`, {body: {text, page: page || null, note, style}}); onChange([quote, ...quotes]); setText(''); setNote('');} catch (cause) {setError(errorText(cause));}
  }
  async function remove(quote: ReadingQuote) {if (!window.confirm('이 문장을 지울까요?')) return; try {await call(`quotes/${quote.id}`, {method: 'DELETE'}); onChange(quotes.filter(item => item.id !== quote.id));} catch (cause) {setError(errorText(cause));}}
  return <section className="rl-panel">
    <form className="rl-form" onSubmit={add}>
      <label>마음에 남은 문장<textarea rows={3} required maxLength={LIMITS.quote} value={text} onChange={event => setText(event.target.value)} placeholder="책에 나온 문장을 그대로 옮겨 적어요"/></label>
      <div className="rl-row"><label>쪽<input inputMode="numeric" value={page} onChange={event => setPage(event.target.value.replace(/\D/g, '').slice(0, 4))}/></label><label className="rl-grow">왜 좋았어요?<input maxLength={LIMITS.quoteNote} value={note} onChange={event => setNote(event.target.value)}/></label></div>
      <StylePicker value={style} onChange={setStyle}/>
      {error && <p className="rl-error" role="alert">{error}</p>}
      <button className="rl-btn rl-primary" disabled={!text.trim()}><Quote size={16}/> 문장 모으기</button>
    </form>
    <QuoteList quotes={quotes.map(quote => ({...quote, bookTitle: book.title}))} onCard={setCard} onRemove={remove}/>
    {card && <PostcardDialog quote={card} bookTitle={book.title} onClose={() => setCard(null)}/>}
  </section>;
}
function StylePicker({value, onChange}: {value: PostcardStyle; onChange: (style: PostcardStyle) => void}) {
  return <div className="rl-styles" role="radiogroup" aria-label="엽서 모양">{POSTCARD_STYLES.map(style => <button type="button" role="radio" aria-checked={value === style} key={style} onClick={() => onChange(style)} style={{background: `linear-gradient(135deg, ${POSTCARD_THEMES[style].bg[0]}, ${POSTCARD_THEMES[style].bg[1]})`, color: POSTCARD_THEMES[style].ink}}>{POSTCARD_THEMES[style].label}</button>)}</div>;
}
function QuoteList({quotes, onCard, onRemove}: {quotes: (ReadingQuote & {bookTitle?: string})[]; onCard: (quote: ReadingQuote & {bookTitle?: string}) => void; onRemove: (quote: ReadingQuote) => void}) {
  if (!quotes.length) return <p className="rl-hint">읽다가 마음에 남은 문장을 모아 봐요. 엽서로도 만들 수 있어요.</p>;
  return <ul className="rl-quotes">{quotes.map(quote => <li key={quote.id} style={{background: `linear-gradient(135deg, ${POSTCARD_THEMES[quote.style].bg[0]}, ${POSTCARD_THEMES[quote.style].bg[1]})`, color: POSTCARD_THEMES[quote.style].ink}}>
    <blockquote>“{quote.text}”</blockquote><small>{quote.bookTitle ? `『${quote.bookTitle}』 ` : ''}{quote.page ? `${quote.page}쪽` : ''}</small>{quote.note && <p>{quote.note}</p>}
    <div className="rl-entry-actions"><button className="rl-btn rl-small" onClick={() => onCard(quote)}><Wand2 size={15}/> 엽서 만들기</button><button className="rl-icon-btn" aria-label="문장 지우기" onClick={() => onRemove(quote)}><Trash2 size={15}/></button></div>
  </li>)}</ul>;
}
function PostcardDialog({quote, bookTitle, onClose}: {quote: ReadingQuote; bookTitle: string; onClose: () => void}) {
  const [style, setStyle] = useState<PostcardStyle>(quote.style), [url, setUrl] = useState(''), [blob, setBlob] = useState<Blob | null>(null), [error, setError] = useState('');
  useEffect(() => {
    let alive = true, made = '';
    drawPostcard(quote, bookTitle, style).then(next => {if (!alive) return; made = URL.createObjectURL(next); setBlob(next); setUrl(made);}).catch(cause => setError(errorText(cause)));
    if (style !== quote.style) void call(`quotes/${quote.id}`, {method: 'PATCH', body: {style}}).catch(() => undefined);
    return () => {alive = false; if (made) URL.revokeObjectURL(made);};
  }, [quote, bookTitle, style]);
  const fileName = `문장엽서-${bookTitle.slice(0, 20)}.png`;
  async function share() {
    if (!blob) return;
    const file = new File([blob], fileName, {type: 'image/png'});
    try {if (navigator.canShare?.({files: [file]})) await navigator.share({files: [file], title: '나의 문장 엽서'}); else setError('이 기기에서는 바로 보내기가 안 돼요. 저장한 뒤 보내 주세요.');} catch {}
  }
  return <Dialog title="문장 엽서" onClose={onClose}>
    <div className="rl-postcard">{url ? <img src={url} alt={`“${quote.text}” 엽서`}/> : <LoaderCircle className="rl-spin" size={28}/>}</div>
    <StylePicker value={style} onChange={setStyle}/>
    {error && <p className="rl-error" role="alert">{error}</p>}
    <div className="rl-form-actions"><a className="rl-btn rl-primary" href={url || undefined} download={fileName} aria-disabled={!url}><Download size={16}/> 저장하기</a><button className="rl-btn" disabled={!blob} onClick={() => void share()}><Share2 size={16}/> 가족에게 보내기</button></div>
  </Dialog>;
}

function BerryTalk({book, messages, left, onChange, onKeep}: {book: ReadingBook; messages: BerryMessage[]; left: number | null; onChange: (messages: BerryMessage[], left: number | null) => void; onKeep: (text: string) => void}) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {end.current?.scrollIntoView({block: 'nearest'});}, [messages.length]);
  async function send(mode: 'ask' | 'imagine' | 'recall') {
    if (busy || (mode === 'ask' && !text.trim())) return;
    setBusy(true); setError('');
    try {
      const result = await call<{messages: BerryMessage[]; berryLeft: number}>(`books/${book.id}/berry`, {body: {mode, text: mode === 'ask' ? text : ''}});
      onChange([...messages, ...result.messages], result.berryLeft); if (mode === 'ask') setText('');
    } catch (cause) {setError(errorText(cause));} finally {setBusy(false);}
  }
  return <section className="rl-panel rl-berry">
    <p className="rl-berry-note"><MessageCircleHeart size={17}/> 베리는 이 책 이야기만 해요. 대신 써 주지는 않지만, 생각을 꺼내도록 도와줘요. 나눈 이야기는 선생님도 볼 수 있어요.</p>
    <div className="rl-chat" aria-live="polite">
      {!messages.length && <div className="rl-bubble rl-from-berry"><p>안녕! 『{book.title}』 같이 이야기해 볼까? 아래 버튼을 눌러도 되고, 궁금한 걸 물어봐도 돼.</p></div>}
      {messages.map(message => <div key={message.id} className={`rl-bubble rl-from-${message.role}${message.flag ? ` rl-flag-${message.flag}` : ''}`}>
        <p>{message.text}</p>
        {message.role === 'berry' && !message.flag && <button className="rl-keep" onClick={() => onKeep(message.text)} title="이 말을 참고해 내 기록을 써요">내 기록에 옮겨 쓰기</button>}
      </div>)}
      {busy && <div className="rl-bubble rl-from-berry"><p><LoaderCircle className="rl-spin" size={16}/> 베리가 생각하는 중…</p></div>}
      <div ref={end}/>
    </div>
    <div className="rl-berry-starters"><button className="rl-btn" disabled={busy || left === 0} onClick={() => void send('imagine')}><Sparkles size={16}/> 상상 열기</button><button className="rl-btn" disabled={busy || left === 0 || !book.entryCount} onClick={() => void send('recall')}><BookOpen size={16}/> 지난 기록 떠올리기</button></div>
    <form className="rl-ask" onSubmit={event => {event.preventDefault(); void send('ask');}}>
      <input maxLength={LIMITS.berryText} value={text} onChange={event => setText(event.target.value)} placeholder="이 책에서 궁금한 걸 물어봐요" disabled={busy || left === 0} aria-label="베리에게 물어보기"/>
      <button className="rl-btn rl-primary" disabled={busy || !text.trim() || left === 0} aria-label="보내기"><Send size={17}/></button>
    </form>
    <small className="rl-left">{left === null ? '' : left > 0 ? `오늘 ${left}번 더 이야기할 수 있어요` : '오늘 이야기는 여기까지! 내일 또 만나요'}</small>
    {error && <p className="rl-error" role="alert">{error}</p>}
  </section>;
}

function ShareBook({book, entries, onChange}: {book: ReadingBook; entries: ReadingEntry[]; onChange: (book: ReadingBook) => void}) {
  const [chosen, setChosen] = useState<string[]>(book.exhibit.entryIds), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const toggle = (id: string) => setChosen(current => current.includes(id) ? current.filter(value => value !== id) : current.length >= LIMITS.exhibitEntries ? current : [...current, id]);
  async function request() {setBusy(true); setError(''); try {onChange((await call<{book: ReadingBook}>(`books/${book.id}/exhibit`, {body: {entryIds: chosen}})).book);} catch (cause) {setError(errorText(cause));} finally {setBusy(false);}}
  async function withdraw() {setBusy(true); try {onChange((await call<{book: ReadingBook}>(`books/${book.id}/exhibit`, {method: 'DELETE'})).book); setChosen([]);} catch (cause) {setError(errorText(cause));} finally {setBusy(false);}}
  const state = book.exhibit.state;
  return <section className="rl-panel">
    <div className={`rl-share-state rl-share-${state}`}>{state === 'none' ? '가족에게 보여 줄 기록을 고르면 선생님이 확인한 뒤 가족 QR 책장에 보여요.' : state === 'pending' ? '선생님이 확인하고 있어요.' : state === 'approved' ? '가족 QR 책장에 보이고 있어요. 고른 기록을 고치면 선생님이 다시 확인해요.' : '선생님이 다시 골라 보자고 하셨어요.'}{book.exhibit.feedback && <p><strong>선생님:</strong> {book.exhibit.feedback}</p>}</div>
    <p className="rl-hint">{book.coverKind === 'drawing' ? '내가 그린 표지도 함께 보여요.' : '책 표지 사진은 보이지 않아요. 내가 그린 표지로 바꾸면 함께 보여요.'} 베리와 나눈 이야기는 보이지 않아요.</p>
    <ul className="rl-pick">{entries.map(entry => <li key={entry.id}><label><input type="checkbox" checked={chosen.includes(entry.id)} onChange={() => toggle(entry.id)}/><span><strong>{KIND_LABELS[entry.kind]} · {shortDate(entry.date)} {pages(entry.pageFrom, entry.pageTo)}</strong>{entry.text.length > 90 ? `${entry.text.slice(0, 90)}…` : entry.text}</span></label></li>)}</ul>
    {error && <p className="rl-error" role="alert">{error}</p>}
    <div className="rl-form-actions">{state !== 'none' && <button className="rl-btn" disabled={busy} onClick={() => void withdraw()}>보여 주기 그만</button>}<button className="rl-btn rl-primary" disabled={busy || !chosen.length} onClick={() => void request()}>{busy ? <LoaderCircle className="rl-spin" size={17}/> : <Send size={17}/>} 선생님께 보여 주기 신청</button></div>
  </section>;
}

function HandIn({homework, book, entries, onClose}: {homework: ReadingHomework; book: ReadingBook; entries: ReadingEntry[]; onClose: () => void}) {
  const [chosen, setChosen] = useState<string[]>(entries.slice(0, 3).map(entry => entry.id)), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(false);
  const picked = entries.filter(entry => chosen.includes(entry.id)).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  async function submit() {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/submissions/finalize', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({assignmentId: homework.id, text: homeworkText(book, picked), title: book.title.slice(0, 60), uploadIds: []})});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.code === 'ALREADY_SUBMITTED' ? '이미 낸 숙제예요. 숙제 화면에서 고칠 수 있어요.' : data.error || '숙제를 내지 못했어요.');
      setDone(true);
    } catch (cause) {setError(errorText(cause));} finally {setBusy(false);}
  }
  return <Dialog title={`숙제 내기 · ${homework.title}`} onClose={onClose} busy={busy}>
    {done ? <div className="rl-empty rl-empty-small"><Check size={34}/><p>숙제를 냈어요! 선생님이 확인해 주실 거예요.</p><Link className="rl-btn rl-primary" href="/student">숙제 화면으로</Link></div> : <>
      {homework.description && <p className="rl-hint">{homework.description}</p>}
      <ul className="rl-pick">{entries.map(entry => <li key={entry.id}><label><input type="checkbox" checked={chosen.includes(entry.id)} onChange={() => setChosen(current => current.includes(entry.id) ? current.filter(id => id !== entry.id) : [...current, entry.id])}/><span><strong>{KIND_LABELS[entry.kind]} · {shortDate(entry.date)} {pages(entry.pageFrom, entry.pageTo)}</strong>{entry.text.length > 90 ? `${entry.text.slice(0, 90)}…` : entry.text}</span></label></li>)}</ul>
      {error && <p className="rl-error" role="alert">{error}</p>}
      <button className="rl-btn rl-primary rl-wide" disabled={busy || !picked.length} onClick={() => void submit()}>{busy ? <LoaderCircle className="rl-spin" size={17}/> : <Send size={17}/>} 기록 {picked.length}개로 숙제 내기</button>
    </>}
  </Dialog>;
}

function QuotesView({onBack}: {onBack: () => void}) {
  const [quotes, setQuotes] = useState<(ReadingQuote & {bookTitle: string})[] | null>(null), [error, setError] = useState(''), [card, setCard] = useState<(ReadingQuote & {bookTitle?: string}) | null>(null);
  useEffect(() => {call<{quotes: (ReadingQuote & {bookTitle: string})[]}>('quotes').then(data => setQuotes(data.quotes)).catch(cause => setError(errorText(cause)));}, []);
  async function remove(quote: ReadingQuote) {if (!window.confirm('이 문장을 지울까요?')) return; try {await call(`quotes/${quote.id}`, {method: 'DELETE'}); setQuotes(current => current?.filter(item => item.id !== quote.id) ?? null);} catch (cause) {setError(errorText(cause));}}
  return <main className="rl-page"><button className="rl-back" onClick={onBack}><ArrowLeft size={17}/> 책장</button>
    <header className="rl-head"><div><h1><Quote size={28}/> 나의 문장 모음</h1><p>여러 책에서 모은 문장이 한곳에 모여요.</p></div></header>
    {error && <p className="rl-error" role="alert">{error}</p>}
    {quotes ? <QuoteList quotes={quotes} onCard={setCard} onRemove={remove}/> : <div className="rl-loading"><LoaderCircle className="rl-spin" size={24}/></div>}
    {card && <PostcardDialog quote={card} bookTitle={card.bookTitle || ''} onClose={() => setCard(null)}/>}
  </main>;
}

/** Year-end keepsake: every book with its records on printable pages. The browser's print dialog saves it as PDF. */
function ExportView({books, name, onBack}: {books: ReadingBook[]; name: string; onBack: () => void}) {
  const [year, setYear] = useState(seoulToday().slice(0, 4)), [details, setDetails] = useState<BookResponse[] | null>(null), [progress, setProgress] = useState(0), [error, setError] = useState('');
  const years = [...new Set(books.map(book => book.startedOn.slice(0, 4)))].sort().reverse();
  const chosen = books.filter(book => book.startedOn.startsWith(year) || book.finishedOn?.startsWith(year)).sort((a, b) => a.startedOn.localeCompare(b.startedOn));
  async function prepare() {
    setDetails(null); setProgress(0); setError('');
    try {const loaded: BookResponse[] = []; for (const book of chosen) {loaded.push(await call<BookResponse>(`books/${book.id}`)); setProgress(loaded.length);} setDetails(loaded);}
    catch (cause) {setError(errorText(cause));}
  }
  return <main className="rl-page rl-export">
    <div className="rl-no-print"><button className="rl-back" onClick={onBack}><ArrowLeft size={17}/> 책장</button>
      <header className="rl-head"><div><h1><Printer size={28}/> 독서 기록 내보내기</h1><p>한 해 동안의 책과 기록을 모아 인쇄하거나 PDF로 저장해요.</p></div></header>
      <div className="rl-form rl-inline"><label>연도<select value={year} onChange={event => {setYear(event.target.value); setDetails(null);}}>{(years.length ? years : [year]).map(value => <option key={value}>{value}</option>)}</select></label>
        <button className="rl-btn rl-primary" disabled={!chosen.length} onClick={() => void prepare()}>{chosen.length}권 모으기</button>
        {details && <button className="rl-btn" onClick={() => window.print()}><Printer size={16}/> 인쇄 · PDF 저장</button>}</div>
      {!details && progress > 0 && <p className="rl-hint">{progress}/{chosen.length}권 모으는 중…</p>}
      {error && <p className="rl-error" role="alert">{error}</p>}
    </div>
    {details && <article className="rl-print">
      <section className="rl-print-cover"><h1>{name}의 독서 기록</h1><p>{year}년 · {details.length}권 · 완독 {details.filter(item => item.book.status === 'done').length}권</p></section>
      {details.map(({book, entries, quotes}) => <section key={book.id} className="rl-print-book">
        <h2>{book.title}</h2><p className="rl-dates">{book.author && `${book.author} · `}{shortDate(book.startedOn)} 시작{book.finishedOn ? ` · ${shortDate(book.finishedOn)} 완독 (${daysBetween(book.startedOn, book.finishedOn)}일)` : ` · ${STATUS_LABELS[book.status]}`}</p>
        {[...entries].reverse().map(entry => <div key={entry.id} className="rl-print-entry"><strong>{shortDate(entry.date)} {pages(entry.pageFrom, entry.pageTo)} · {KIND_LABELS[entry.kind]}</strong><p>{entry.text}</p></div>)}
        {quotes.length > 0 && <div className="rl-print-quotes"><h3>모은 문장</h3>{quotes.map(quote => <p key={quote.id}>“{quote.text}”{quote.page ? ` (${quote.page}쪽)` : ''}</p>)}</div>}
      </section>)}
    </article>}
  </main>;
}

function Dialog({title, onClose, busy, children}: {title: string; onClose: () => void; busy?: boolean; children: React.ReactNode}) {
  useEffect(() => {const key = (event: KeyboardEvent) => {if (event.key === 'Escape' && !busy) onClose();}; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);}, [busy, onClose]);
  return <div className="rl-overlay" role="presentation" onMouseDown={event => {if (event.target === event.currentTarget && !busy) onClose();}}>
    <div className="rl-dialog" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="rl-icon-btn" aria-label="닫기" disabled={busy} onClick={onClose}><X size={18}/></button></header><div className="rl-dialog-body">{children}</div></div>
  </div>;
}
