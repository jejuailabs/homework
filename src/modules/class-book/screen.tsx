'use client';
import Link from 'next/link';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {BookOpen, Check, ChevronRight, Download, Eye, LoaderCircle, Printer, RefreshCw, Smartphone, Trash2, User, Users, WandSparkles} from 'lucide-react';
import {durationLabel, offWorks, schoolYear, searchTopics, secondsLeft, toSkip} from './policy';
import Picker from './picker';
import {sampleCover} from './print/sample-cover.mjs';
import {TEMPLATES, type BookFileKind, type BookFormat, type BookHome, type BookInput, type BookJobView, type BookPreview, type Topic, type TopicList} from './types';
import './styles.css';

type ClassRow = {id: string; name: string};
const API = '/api/class-books';
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {cache: 'no-store', ...init}), data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '잠시 후 다시 시도해 주세요.'), {status: response.status});
  return data;
}
const post = (value: unknown = {}): RequestInit => ({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)});
const size = (bytes: number) => bytes >= 1024 * 1024 ? `${Math.round(bytes / 1024 / 1024)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
const FILES: Record<BookFileKind, string> = {print: '인쇄용 내지', cover: '인쇄용 표지', ebook: '이북'};
const TITLES = {class: '우리가 자란 한 해', student: '나의 그림 이야기'};
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul'}).format(new Date());
const active = (job: BookJobView) => ['queued', 'working'].includes(job.status) && !job.retryable;

/** The earlier maker still holds books people made there, and does a few things this one does not. */
const OLD = <p className="cbk-hint cbk-old">전에 만든 작품집을 받거나, 숙제·참여보드 사진까지 담으려면 <Link href="/teacher/artbooks">예전 작품집</Link>을 열어 주세요.</p>;

export default function ClassBookScreen() {
  const [state, setState] = useState<'loading' | 'ready' | 'closed'>('loading'), [classes, setClasses] = useState<ClassRow[]>([]), [classId, setClassId] = useState('');
  const [home, setHome] = useState<BookHome | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState<'' | 'preview' | 'make'>('');
  const [input, setInput] = useState<Omit<BookInput, 'skip'>>(() => ({kind: 'class', studentId: '', template: 'gallery', ...schoolYear(today()), title: TITLES.class, teacher: '', letter: '', closing: '', formats: ['print', 'ebook']}));
  const [shown, setShown] = useState<(BookPreview & {key: string}) | null>(null), [now, setNow] = useState(() => Date.now());
  const request = useRef({key: '', id: ''}), listTop = useRef<HTMLElement>(null), currentClass = useRef('');
  const [topics, setTopics] = useState<Topic[] | null>(null), [off, setOff] = useState<Set<string>>(new Set()), saving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const set = <K extends keyof typeof input>(key: K, value: (typeof input)[K]) => setInput(v => ({...v, [key]: value}));
  const skip = useMemo(() => toSkip(topics ?? [], off), [topics, off]);
  const chosen = useMemo(() => searchTopics(topics ?? [], {from: input.from, to: input.to, studentId: input.studentId, shape: 'all', made: 'all', text: ''}).reduce((n, s) => n + s.works.filter(w => !off.has(w.key)).length, 0), [topics, off, input.from, input.to, input.studentId]);
  const key = JSON.stringify([classId, input, skip]), jobs = home?.jobs ?? [], working = jobs.some(active);
  // Counted from the list, so a child who only has added pictures can be chosen too.
  const each = useMemo(() => {const n = new Map<string, number>(); for (const t of topics ?? []) for (const w of t.works) if (w.date >= input.from && w.date <= input.to) n.set(w.studentId, (n.get(w.studentId) ?? 0) + 1); return n;}, [topics, input.from, input.to]);
  const student = home?.students.find(s => s.id === input.studentId);

  useEffect(() => {
    call<{classes: ClassRow[]}>(API).then(r => {setClasses(r.classes); setClassId(r.classes[0]?.id || ''); setState('ready');})
      .catch(e => {setState(e.status === 404 ? 'closed' : 'ready'); if (e.status !== 404) setError(e.message);});
  }, []);
  const load = useCallback(async (id: string) => {
    currentClass.current = id; setHome(null); setTopics(null); setShown(null); setError(''); setInput(v => ({...v, studentId: ''}));
    try {
      const [data, list] = await Promise.all([call<BookHome>(`${API}/${id}`), call<TopicList>(`${API}/${id}/topics`)]);
      if (currentClass.current === id) {setHome(data); setTopics(list.topics); setOff(offWorks(list.topics, list.skip));}
    }
    catch (e) {if (currentClass.current === id) setError((e as Error).message);}
  }, []);
  useEffect(() => {if (classId) void load(classId);}, [classId, load]);
  /** After pictures were added or deleted. What was chosen on this screen stays as it is. */
  const reload = useCallback(async () => {const list = await call<TopicList>(`${API}/${classId}/topics`); if (currentClass.current !== classId) return; const kept = offWorks(list.topics, toSkip(topics ?? [], off)); setTopics(list.topics); setOff(kept);}, [classId, topics, off]);
  const choosing = (next: Set<string>) => {
    setOff(next); clearTimeout(saving.current);
    const at = classId, value = toSkip(topics ?? [], next);
    saving.current = setTimeout(() => void call(`${API}/${at}/picks`, post({skip: value})).catch(() => {}), 700);
  };
  const refresh = useCallback(async () => {
    const data = await call<{jobs: BookJobView[]}>(`${API}/${classId}/jobs`);
    setHome(h => h && h.classId === classId ? {...h, jobs: data.jobs} : h);
  }, [classId]);

  // The book is made on the server. This page only looks at how far it is, and catches up when it is opened again.
  useEffect(() => {
    if (!working) return;
    const look = () => {if (!document.hidden) void refresh().catch(() => {});};
    const poll = setInterval(look, 6000), tick = setInterval(() => setNow(Date.now()), 1000);
    document.addEventListener('visibilitychange', look);
    return () => {clearInterval(poll); clearInterval(tick); document.removeEventListener('visibilitychange', look);};
  }, [working, refresh]);

  const choose = (kind: BookInput['kind']) => setInput(v => ({...v, kind, studentId: '', title: v.title === TITLES[v.kind] ? TITLES[kind] : v.title}));
  const format = (name: BookFormat) => set('formats', input.formats.includes(name) ? input.formats.filter(f => f !== name) : [...input.formats, name]);
  const missing = input.kind === 'student' && !input.studentId ? '어느 아이의 작품집인지 먼저 골라 주세요.'  : !chosen ? '문집에 넣을 작품을 골라 주세요.' : !input.title.trim() ? '책 제목을 써 주세요.' : !input.formats.length ? '인쇄용과 이북용 중 하나 이상을 골라 주세요.' : '';

  async function run(kind: 'preview' | 'make', work: () => Promise<void>) {
    setBusy(kind); setError('');
    try {await work();} catch (e) {setError((e as Error).message);} finally {setBusy('');}
  }
  const showPreview = () => run('preview', async () => setShown({...await call<BookPreview>(`${API}/${classId}/preview`, post({input: {...input, skip}})), key}));
  const make = () => run('make', async () => {
    if (request.current.key !== key) request.current = {key, id: crypto.randomUUID()};
    await call(`${API}/${classId}/jobs`, post({requestId: request.current.id, input: {...input, skip}}));
    request.current = {key: '', id: ''};
    await refresh(); setNow(Date.now());
    listTop.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
  });
  async function act(work: () => Promise<unknown>) {setError(''); try {await work(); await refresh();} catch (e) {setError((e as Error).message);}}
  const download = (job: BookJobView, file: BookFileKind) => act(async () => {
    const {url} = await call<{url: string}>(`${API}/${classId}/jobs/${job.id}/download?file=${file}`);
    const link = document.createElement('a'); link.href = url; link.rel = 'noopener'; document.body.append(link); link.click(); link.remove();
  });
  const remove = (job: BookJobView) => {if (window.confirm(active(job) ? '만들고 있는 문집을 그만두고 지울까요?' : '이 문집을 지울까요? 전시실 작품은 그대로 남아요.')) void act(() => call(`${API}/${classId}/jobs/${job.id}`, {method: 'DELETE'}));};

  if (state === 'loading') return <p className="cbk-status" role="status"><LoaderCircle className="spin" size={20}/>문집을 준비하고 있어요</p>;
  if (state === 'closed') return <div className="cbk"><p className="cbk-empty">지금은 문집 만들기를 잠시 닫아 두었어요.</p>{OLD}</div>;
  return <div className="cbk">
    <header className="cbk-head"><div><h1 className="page-title">문집 만들기</h1><p className="page-description">한 해 동안 전시실에 걸린 작품을 책으로 엮어요. 인쇄용과 이북용 파일이 함께 나와요.</p></div>
      {classes.length > 1 && <label>학급<select value={classId} onChange={e => setClassId(e.target.value)}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</header>
    <p className="cbk-notice"><BookOpen size={18}/><span><b>전시실에 걸린 작품이 먼저 모두 골라져 있어요.</b> 뺄 것만 빼면 돼요. 숙제는 숙제 화면에서 ‘전시실로 보내기’를 누르면 여기에 나와요.</span></p>
    {error && <p className="cbk-error" role="alert">{error}</p>}
    {!classes.length ? <p className="cbk-empty">먼저 학급을 만들어 주세요.</p> : !home || !topics ? !error && <p className="cbk-status" role="status"><LoaderCircle className="spin" size={20}/>작품을 세고 있어요</p> : <>
      {!!jobs.length && <section className="cbk-jobs" ref={listTop} aria-label="내 문집"><h2>내 문집</h2>
        {working && <p className="cbk-hint">창을 닫거나 컴퓨터를 꺼도 계속 만들어져요. 나중에 이 화면에서 받으면 돼요.</p>}
        {jobs.map(job => <Job key={job.id} job={job} now={now} onDownload={file => void download(job, file)} onRetry={() => void act(() => call(`${API}/${classId}/jobs/${job.id}/retry`, post()))} onRemove={() => remove(job)}/>)}
        <p className="cbk-hint">완성된 문집은 {home.keepDays}일 동안 보관해요. 받은 파일은 계속 쓸 수 있어요.</p></section>}

      <section className="cbk-step"><h2><i>1</i>어떤 책을 만들까요?</h2>
        <div className="cbk-kinds">
          <button type="button" aria-pressed={input.kind === 'class'} onClick={() => choose('class')}><Users size={22}/><strong>우리 반 문집</strong><small>반 아이들 작품을 모두 한 권에</small></button>
          <button type="button" aria-pressed={input.kind === 'student'} onClick={() => choose('student')}><User size={22}/><strong>아이 작품집</strong><small>한 아이의 작품만 모아 부모님께</small></button>
        </div>
        {input.kind === 'student' && (home.students.length ? <div className="cbk-children" role="group" aria-label="아이 고르기">{home.students.map(s => <button type="button" key={s.id} disabled={!each.get(s.id)} aria-pressed={input.studentId === s.id} onClick={() => set('studentId', s.id)}>{s.name}<small>{each.get(s.id) ?? 0}점</small></button>)}</div> : <p className="cbk-empty">학급에 등록된 아이가 없어요.</p>)}
      </section>

      <section className="cbk-step"><h2><i>2</i>넣을 작품을 골라요<small className="cbk-chosen">{chosen.toLocaleString()}점 골랐어요</small></h2>
        <Picker key={classId} url={`${API}/${classId}`} topics={topics} off={off} onOff={choosing} from={input.from} to={input.to} onRange={set} studentId={input.studentId} students={home.students} call={call} onReload={reload}/>
      </section>

      {!!home.works && <Link className="cbk-entry cbk-tidy" href={`/teacher/books/photos?class=${encodeURIComponent(classId)}`}><WandSparkles size={22}/><span><strong>사진 다듬기</strong><small>책상이 보이거나 비뚤고 뿌연 사진을 문집에 넣기 전에 고쳐요</small></span><ChevronRight size={18}/></Link>}

      <section className="cbk-step"><h2><i>3</i>디자인을 골라요</h2>
        <Designs className={home.className} year={input.from.slice(0, 4)} kind={input.kind} chosen={input.template} onChoose={id => set('template', id)}/>
      </section>

      <section className="cbk-step"><h2><i>4</i>책에 넣을 글</h2>
        <div className="cbk-fields">
          <label className="wide">책 제목<input value={input.title} maxLength={40} onChange={e => set('title', e.target.value)}/></label>
          <label className="wide">선생님 이름 <small>글 끝에 들어가요</small><input value={input.teacher} maxLength={30} placeholder="예: 3학년 1반 선생님" onChange={e => set('teacher', e.target.value)}/></label>
          <label className="wide">{input.kind === 'student' ? `${student?.name ?? '아이'}에게 한마디` : '여는 글'} <small>비우면 이 쪽은 빠져요</small><textarea rows={4} value={input.letter} maxLength={2000} onChange={e => set('letter', e.target.value)}/></label>
          <label className="wide">선생님 맺음말 <small>책 마지막에 들어가요. 비우면 빠져요</small><textarea rows={4} value={input.closing} maxLength={2000} onChange={e => set('closing', e.target.value)}/></label>
        </div>
        <div className="cbk-formats">
          <label><input type="checkbox" checked={input.formats.includes('print')} onChange={() => format('print')}/><Printer size={18}/><span><b>인쇄용</b><small>제본 여백과 재단 여유가 있는 내지, 표지 파일</small></span></label>
          <label><input type="checkbox" checked={input.formats.includes('ebook')} onChange={() => format('ebook')}/><Smartphone size={18}/><span><b>이북용</b><small>화면으로 보는 가벼운 한 파일, 차례를 누르면 이동</small></span></label>
        </div>
      </section>

      <section className="cbk-step"><h2><i>5</i>미리 보고 만들기</h2>
        {!home.ready && <p className="cbk-hint">문집 제작 서버를 준비하고 있어요. 미리보기는 지금도 볼 수 있어요.</p>}
        {missing && <p className="cbk-hint">{missing}</p>}
        <div className="cbk-actions"><button type="button" className="cbk-button" disabled={!!busy || !!missing} onClick={() => void showPreview()}>{busy === 'preview' ? <LoaderCircle className="spin" size={18}/> : <Eye size={18}/>}{busy === 'preview' ? '작품을 불러오는 중' : '미리보기'}</button>
          <button type="button" className="cbk-button is-main" disabled={!!busy || !!missing || !home.ready} onClick={() => void make()}>{busy === 'make' ? <LoaderCircle className="spin" size={18}/> : <BookOpen size={18}/>}{busy === 'make' ? '작품을 모으는 중' : input.kind === 'student' && student ? `${student.name} 작품집 만들기` : '문집 만들기'}</button></div>
        {shown && <Preview preview={shown} old={shown.key !== key}/>}
      </section>
    </>}
    {OLD}
  </div>;
}

/** Every design as its real cover, drawn small with a made-up picture. */
function Designs({className, year, kind, chosen, onChoose}: {className: string; year: string; kind: BookInput['kind']; chosen: string; onChoose: (id: string) => void}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cover = box.current?.querySelector<HTMLElement>('.cbk-cover');
    if (!cover) return;
    // The iframe is an A4 page, 794px wide.
    const watch = new ResizeObserver(([entry]) => box.current?.style.setProperty('--shrink', String(entry.contentRect.width / 794)));
    watch.observe(cover);
    return () => watch.disconnect();
  }, []);
  const covers = useMemo(() => Object.fromEntries(TEMPLATES.map(t => [t.id, sampleCover(t.id, kind, className, year, TITLES[kind])])), [kind, className, year]);
  return <div className="cbk-designs" ref={box}>{TEMPLATES.map(t => <button type="button" key={t.id} aria-pressed={chosen === t.id} onClick={() => onChoose(t.id)}><span className="cbk-cover" aria-hidden="true"><iframe title="" tabIndex={-1} loading="lazy" sandbox="" srcDoc={covers[t.id]}/></span><strong>{t.name}{chosen === t.id && <Check size={15}/>}</strong><small>{t.note}</small></button>)}</div>;
}

function Job({job, now, onDownload, onRetry, onRemove}: {job: BookJobView; now: number; onDownload: (file: BookFileKind) => void; onRetry: () => void; onRemove: () => void}) {
  const going = active(job), left = secondsLeft(job, now);
  // Between two finished parts the bar moves on with the clock, but never past the next real step.
  const spent = job.startedAt ? (now - Date.parse(job.startedAt)) / 1000 : 0, percent = Math.max(job.percent, going && job.startedAt ? Math.min(job.percent + 6, 97, Math.round(spent / (spent + left) * 100)) : 0);
  return <article className="cbk-job"><div className="cbk-job-head"><div><strong>{job.kind === 'student' ? `${job.studentName} 작품집` : '우리 반 문집'} · {job.title}</strong><small>작품 {job.works}점 · {job.pages}쪽</small></div><button type="button" className="cbk-icon" aria-label={`${job.title} 지우기`} onClick={onRemove}><Trash2 size={17}/></button></div>
    {going && <><div className="cbk-bar" role="progressbar" aria-label="만드는 중" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{width: `${Math.max(2, percent)}%`}}/></div>
      <p className="cbk-progress"><span>{job.status === 'queued' && !job.startedAt ? '순서를 기다리고 있어요' : job.joining ? '한 권으로 묶고 있어요' : '작품을 쪽마다 넣고 있어요'}</span><b>{percent}% · {durationLabel(left)} 남음</b></p></>}
    {job.message && <p className="cbk-error" role="alert">{job.message}{!!job.broken.length && <small>{job.broken.join(', ')}</small>}</p>}
    {job.retryable && <button type="button" className="cbk-button" onClick={onRetry}><RefreshCw size={17}/>{job.broken.length ? '그 작품을 빼고 다시 만들기' : '다시 만들기'}</button>}
    {job.status === 'ready' && <><div className="cbk-files">{job.files.map(f => <button type="button" className="cbk-button" key={f.kind} onClick={() => onDownload(f.kind)}><Download size={17}/>{FILES[f.kind]}<small>{size(f.size)}</small></button>)}</div>
      {!!job.spine && <p className="cbk-hint">표지의 책등은 {job.spine}mm로 넣었어요. 종이에 따라 달라지니 인쇄를 맡기기 전에 인쇄소에 확인해 주세요.</p>}</>}
  </article>;
}

function Preview({preview, old}: {preview: BookPreview; old: boolean}) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  // An A4 page is 794px wide on screen.
  const html = useMemo(() => width ? preview.html.replace('__ZOOM__', String(Math.min(.8, (width - 34) / 794))) : '', [preview.html, width]);
  return <div className="cbk-preview"><p className="cbk-summary">작품 {preview.works}점 · {preview.pages}쪽 · 만드는 데 {durationLabel(preview.estimate)}</p>
    <p className="cbk-hint">{old ? '설정이 바뀌었어요. 미리보기를 다시 눌러 주세요.' : '표지와 앞쪽, 맨 뒤쪽만 보여 드려요. 실제 파일은 사진이 더 선명해요.'}</p>
    <div ref={box} className={old ? 'is-old' : ''}>{html && <iframe title="문집 미리보기" sandbox="" srcDoc={html}/>}</div></div>;
}
