'use client';
import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {classMetadataFetch} from '@/lib/class-metadata-cache';
import ShareButton from '@/modules/app-share/share';
import {BOOKS, BOOK_PAGES, bookFile, bookPage} from './book';
import {coloringApi, photoForSheet, putImage, said} from './client';
import Desk from './desk';
import type {Shape} from './engine/size';
import type {Level} from './flat';
import {DRAWS_PER_SHEET, FREE_SHEETS, LEVELS, MAX_TITLE, type Method, type Quota} from './policy';
import {TaskView, type TaskCard} from './task';
import './ui.css';

type Classroom = {id: string; name: string};
export type Sheet = {
  id: string; title: string; shape: Shape; status: 'waiting' | 'drawing' | 'ready' | 'failed'; error: string | null; method: Method | null; level: Level; drawing: {method: Method; level: Level} | null;
  cells: number; draws: number; charged: boolean; files: {line: string; map: string; small: string} | null; createdAt: string;
};
type Home = {sheets: Sheet[]; quota: Quota; ai: boolean; admin: boolean; class?: Classroom; students?: number; tasks?: TaskCard[]};
type Place = {view: '' | 'book' | 'sheet' | 'page' | 'task'; id: string};
const KEYS = ['task', 'sheet', 'page', 'book'] as const;

export default function ColoringTeacher() {
  const query = useSearchParams(), router = useRouter();
  const [classes, setClasses] = useState<Classroom[] | null>(null), [classId, setClassId] = useState(query.get('classId') ?? ''), [home, setHome] = useState<Home | null>(null), [error, setError] = useState(''), [photo, setPhoto] = useState<{blob: Blob; shape: Shape} | null>(null), [picking, setPicking] = useState(false);
  const key = KEYS.find(name => query.get(name)), place: Place = {view: key ?? '', id: key ? query.get(key)! : ''};
  useEffect(() => {
    let alive = true;
    classMetadataFetch('/api/classes').then(async response => {
      if (!response.ok) throw new Error('학급을 불러오지 못했어요.');
      const rows = (await response.json()).classes as Classroom[];
      if (alive) {setClasses(rows); setClassId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? '');}
    }).catch(cause => {if (alive) {setClasses([]); setError(said(cause));}});
    return () => {alive = false;};
  }, []);
  const load = useCallback(async () => {
    if (!classes) return;
    try {setHome(await coloringApi<Home>(`home${classId ? `?classId=${classId}` : ''}`)); setError('');} catch (cause) {setError(said(cause));}
  }, [classes, classId]);
  useEffect(() => {if (!place.view) void load();}, [load, place.view]);
  const go = (view: Place['view'] = '', id = '1') => {setPhoto(null); router.push(`/teacher/coloring?${new URLSearchParams({...(classId ? {classId} : {}), ...(view ? {[view]: id} : {})})}`, {scroll: false}); window.scrollTo({top: 0});};
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setPicking(true); setError('');
    try {setPhoto(await photoForSheet(file)); window.scrollTo({top: 0});} catch (cause) {setError(said(cause));} finally {setPicking(false);}
  };
  const classroom = classes?.find(row => row.id === classId) ?? null;
  const classPick = classes && classes.length > 1 && <label className="clr-class"><span>학급</span><select value={classId} onChange={event => {setClassId(event.target.value); setHome(null);}}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>;
  const give = {classroom, classPick, onGiven: (id: string) => go('task', id)};

  if (place.view === 'task') return <div className="clr clr-page"><TaskView key={place.id} taskId={place.id} onBack={() => go()}/></div>;
  if (place.view === 'sheet') return <div className="clr clr-page"><SheetView key={place.id} sheetId={place.id} give={give} onBack={() => go()}/></div>;
  if (place.view === 'page') return <div className="clr clr-page"><PageView key={place.id} pageId={place.id} give={give} onBack={() => go('book')}/></div>;
  if (place.view === 'book') return <div className="clr clr-page"><Back onClick={() => go()}>컬러링</Back><header className="clr-top"><h1>기본 도안</h1></header>
    {BOOKS.map(book => <section key={book.id} className="clr-part"><h2>{book.name}</h2><ul className="clr-grid is-small">{book.pages.map(page => <li key={page.id}><button type="button" className="clr-card" onClick={() => go('page', page.id)}><span className="clr-pic"><img src={bookFile(page.id, 'small')} alt="" loading="lazy"/></span><strong>{page.title}</strong></button></li>)}</ul></section>)}</div>;
  if (photo) return <div className="clr clr-page"><PhotoView photo={photo} home={home} onBack={() => setPhoto(null)} onMade={id => go('sheet', id)}/></div>;
  return <div className="clr clr-page">
    <header className="clr-top"><h1>컬러링</h1>{classPick}</header>
    {error && <p className="clr-bad" role="alert">{error} <button type="button" onClick={() => void load()}>다시 불러오기</button></p>}
    <div className="clr-start">
      <label className={`clr-door is-photo${picking ? ' is-busy' : ''}`}><input type="file" accept="image/*" disabled={picking} onChange={event => {void choose(event.target.files?.[0]); event.target.value = '';}}/><strong>{picking ? '사진을 여는 중이에요' : '내 사진으로 만들기'}</strong><span>찍은 사진이 색칠 도안으로 바뀌어요</span></label>
      <button type="button" className="clr-door is-book" onClick={() => go('book')}><img src={bookFile('pony', 'small')} alt=""/><strong>기본 도안에서 고르기</strong><span>제주 돌 이야기 {BOOK_PAGES.length}장을 바로 나눠 줘요</span></button>
    </div>
    {!home && !error && <p className="clr-quiet" role="status">불러오는 중이에요</p>}
    {classes && !classes.length && !error && <p className="clr-none">학급을 먼저 만들면 아이들에게 나눠 줄 수 있어요.</p>}
    {home?.class && <section className="clr-part"><h2>{home.class.name}에서 칠하는 그림</h2>
      {home.tasks?.length ? <ul className="clr-grid">{home.tasks.map(task => <li key={task.id}><button type="button" className="clr-card" onClick={() => go('task', task.id)}><span className="clr-pic">{task.small && <img src={task.small} alt=""/>}</span><strong>{task.title}</strong><small className={task.done ? 'is-done' : ''}>{task.status === 'closed' ? '마친 컬러링 · ' : ''}{home.students}명 중 {task.done}명이 냈어요</small></button></li>)}</ul> : <p className="clr-none">아직 나눠 준 컬러링이 없어요. 위에서 그림을 하나 골라 보세요.</p>}</section>}
    {!!home?.sheets.length && <section className="clr-part"><h2>내가 만든 도안</h2><ul className="clr-grid">{home.sheets.map(sheet => <li key={sheet.id}><button type="button" className="clr-card" onClick={() => go('sheet', sheet.id)}><span className="clr-pic">{sheet.files ? <img src={sheet.files.small} alt=""/> : <em>{sheet.status === 'drawing' ? '그리는 중' : '다시 그려 주세요'}</em>}</span><strong>{sheet.title}</strong><small>{sheet.status === 'drawing' ? '그리는 중이에요' : sheet.method === 'ai' ? `깔끔한 선그림 · ${sheet.cells}칸` : sheet.method ? `빠른 색칠판 · ${sheet.cells}칸` : '아직 도안이 없어요'}</small></button></li>)}</ul></section>}
    {home && <section className="clr-foot"><QuotaLine quota={home.quota}/>{home.admin && <Grant/>}</section>}
  </div>;
}

export const Back = ({onClick, children}: {onClick: () => void; children: ReactNode}) => <button type="button" className="clr-back" onClick={onClick}>← {children}</button>;

function QuotaLine({quota}: {quota: Quota}) {
  return <div className="clr-quota"><span>AI 선그림 <b>{quota.limit}개 중 {quota.used}개</b> 썼어요</span>
    {quota.limit <= 10 && <span className="clr-dots" aria-hidden="true">{Array.from({length: quota.limit}, (_, index) => <i key={index} className={index < quota.used ? 'is-used' : ''}/>)}</span>}
    {!quota.left && <a href="/contact?from=coloring">도안 더 쓰기 신청</a>}</div>;
}
/** 관리자만: 신청한 선생님에게 AI 도안을 더 준다. */
function Grant() {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  return <details className="clr-grant"><summary>선생님에게 AI 도안 더 주기 (관리자)</summary><form onSubmit={async event => {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form); setBusy(true); setNote('');
    try {const done = await coloringApi<{email: string; extra: number}>('grant', 'POST', {email: String(data.get('email') ?? '').trim(), count: Number(data.get('count'))}); setNote(`${done.email} 선생님이 이제 ${done.extra}개를 더 쓸 수 있어요.`); form.reset();} catch (cause) {setNote(said(cause));} finally {setBusy(false);}
  }}><label>선생님 이메일<input name="email" type="email" required autoComplete="off"/></label><label>개수<input name="count" type="number" min={1} max={200} defaultValue={5} required/></label><button type="submit" disabled={busy}>더 주기</button></form><p role="status">{note}</p></details>;
}

/** 그림을 바꾸는 방법과 칸 크기. */
function Options({method, level, onMethod, onLevel, ai, block, disabled, quota}: {quota?: Quota; method: Method; level: Level; onMethod: (next: Method) => void; onLevel: (next: Level) => void; ai: boolean; block?: string; disabled?: boolean}) {
  return <>
    <h3 id="clr-method">그림 바꾸는 방법</h3>
    <div className="clr-choice" role="group" aria-labelledby="clr-method">
      <button type="button" aria-pressed={method === 'simple'} disabled={disabled} onClick={() => onMethod('simple')}>빠른 색칠판<small>무료, 몇 장이든</small></button>
      <button type="button" aria-pressed={method === 'ai'} disabled={disabled || !ai || !!block} onClick={() => onMethod('ai')}>깔끔한 선그림<small>AI, 기본 {quota?.limit ?? FREE_SHEETS}개</small></button>
    </div>
    <p className="clr-note">{block ?? (!ai ? '지금은 AI 그리기를 쓸 수 없어요.' : method === 'ai' ? 'AI로 그릴 때는 사진이 AI 회사로 보내져요. 아이 얼굴이 나온 사진은 빠른 색칠판을 써 주세요.' : '사진의 큰 색을 따라 칸을 나눠요. 사진이 우리 서버 밖으로 나가지 않아요.')}</p>
    <h3 id="clr-level">칸 크기</h3>
    <div className="clr-choice is-three" role="group" aria-labelledby="clr-level">{LEVELS.map(item => <button key={item.id} type="button" aria-pressed={level === item.id} disabled={disabled} onClick={() => onLevel(item.id)}>{item.name}</button>)}</div>
  </>;
}
const quotaBlock = (quota: Quota | undefined, charged = false) => !quota || charged && quota.triesLeft ? undefined : !quota.left ? 'AI 도안을 다 썼어요. 빠른 색칠판은 계속 쓸 수 있어요.' : !quota.triesLeft ? 'AI로 그려 볼 수 있는 횟수를 다 썼어요.' : undefined;

/** 사진을 고른 뒤 도안을 만들기 전. */
function PhotoView({photo, home, onBack, onMade}: {photo: {blob: Blob; shape: Shape}; home: Home | null; onBack: () => void; onMade: (id: string) => void}) {
  const [title, setTitle] = useState(''), [method, setMethod] = useState<Method>('simple'), [level, setLevel] = useState<Level>('normal'), [step, setStep] = useState(''), [error, setError] = useState(''), [url, setUrl] = useState(''), requestId = useRef(crypto.randomUUID());
  useEffect(() => {const made = URL.createObjectURL(photo.blob); setUrl(made); return () => URL.revokeObjectURL(made);}, [photo]);
  const ai = home?.ai ?? true, block = quotaBlock(home?.quota), use: Method = ai && !block ? method : 'simple';
  const make = async () => {
    setError(''); setStep('사진을 올리는 중이에요');
    try {
      const made = await coloringApi<{id: string; uploadUrl: string}>('sheets', 'POST', {title: title.trim() || '우리 반 컬러링', shape: photo.shape, size: photo.blob.size, requestId: requestId.current});
      await putImage(made.uploadUrl, photo.blob); setStep('그리기를 시작해요');
      await coloringApi(`sheets/${made.id}/draw`, 'POST', {method: use, level}); onMade(made.id);
    } catch (cause) {setError(said(cause)); setStep('');}
  };
  return <><Back onClick={onBack}>컬러링</Back><div className="clr-make">
    <div className={`clr-wall is-${photo.shape}`}>{url && <img src={url} alt="고른 사진"/>}</div>
    <div className="clr-side"><label className="clr-name">도안 이름<input value={title} maxLength={MAX_TITLE} placeholder="예: 봄 소풍 나무" disabled={!!step} onChange={event => setTitle(event.target.value)}/></label>
      <Options method={use} level={level} onMethod={setMethod} onLevel={setLevel} ai={ai} block={block} disabled={!!step} quota={home?.quota}/>
      {home && use === 'ai' && <QuotaLine quota={home.quota}/>}
      {error && <p className="clr-bad" role="alert">{error}</p>}
      <button type="button" className="clr-go" disabled={!!step} onClick={() => void make()}>{step || '도안 만들기'}</button></div>
  </div></>;
}

type Give = {classroom: Classroom | null; classPick: ReactNode; onGiven: (taskId: string) => void};
/** 우리 반에 나눠 주기. 두 번 눌러도 한 번만 나간다. */
function GiveOut({source, title, give}: {source: {sheetId: string} | {bookId: string}; title: string; give: Give}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), requestId = useRef(crypto.randomUUID()), {classroom} = give;
  const send = async () => {
    setBusy(true); setError('');
    try {give.onGiven((await coloringApi<{id: string}>('tasks', 'POST', {...source, title, classId: classroom!.id, requestId: requestId.current})).id);} catch (cause) {setError(said(cause)); setBusy(false);}
  };
  return <>{give.classPick}{error && <p className="clr-bad" role="alert">{error}</p>}<button type="button" className="clr-go" disabled={busy || !classroom} onClick={() => void send()}>{busy ? '나눠 주는 중이에요' : classroom ? `${classroom.name}에 나눠 주기` : '학급을 먼저 만들어 주세요'}</button></>;
}

function PageView({pageId, give, onBack}: {pageId: string; give: Give; onBack: () => void}) {
  const page = bookPage(pageId), [trying, setTrying] = useState(false);
  if (!page) return <><Back onClick={onBack}>기본 도안</Back><p className="clr-none">도안을 찾을 수 없어요.</p></>;
  return <><Back onClick={onBack}>기본 도안</Back><div className="clr-make"><div className="clr-wall is-wide"><img src={bookFile(page.id, 'line')} alt={`${page.title} 도안`}/></div>
    <div className="clr-side"><h1>{page.title}</h1><p className="clr-lead">{page.line}</p><p className="clr-note">{page.cells.toLocaleString()}칸 · AI 도안 횟수에 들지 않아요</p><button type="button" className="clr-plain" onClick={() => setTrying(true)}>직접 칠해 보기</button><GiveOut source={{bookId: page.id}} title={page.title} give={give}/></div></div>
    {trying && <Desk title={page.title} shape="wide" line={bookFile(page.id, 'line')} map={bookFile(page.id, 'map')} backup={`/api/coloring/book/${page.id}`} state="연습" onClose={() => setTrying(false)}/>}</>;
}

/** 만든 도안 한 장: 그리는 동안 기다리고, 다 되면 나눠 주거나 다시 그린다. */
function SheetView({sheetId, give, onBack}: {sheetId: string; give: Give; onBack: () => void}) {
  const [data, setData] = useState<{sheet: Sheet; quota: Quota; ai: boolean} | null>(null), [error, setError] = useState(''), [trying, setTrying] = useState(false), [again, setAgain] = useState(false), [method, setMethod] = useState<Method>('ai'), [level, setLevel] = useState<Level>('normal'), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [title, setTitle] = useState('');
  const load = useCallback(async () => {try {const next = await coloringApi<{sheet: Sheet; quota: Quota; ai: boolean}>(`sheets/${sheetId}`); setData(next); setTitle(next.sheet.title); setError('');} catch (cause) {setError(said(cause));}}, [sheetId]);
  useEffect(() => {void load();}, [load]);
  const drawing = data?.sheet.status === 'drawing';
  useEffect(() => {if (!drawing) return; const timer = setInterval(() => void load(), 3000); return () => clearInterval(timer);}, [drawing, load]);
  if (!data) return <><Back onClick={onBack}>컬러링</Back>{error ? <p className="clr-bad" role="alert">{error}</p> : <p className="clr-quiet" role="status">불러오는 중이에요</p>}</>;
  const {sheet, quota, ai} = data, full = sheet.draws >= DRAWS_PER_SHEET, block = full ? `한 도안은 AI로 ${DRAWS_PER_SHEET}번까지 그릴 수 있어요.` : quotaBlock(quota, sheet.charged), use: Method = ai && !block ? method : 'simple', options = again || !sheet.files;
  const draw = async (by: Method = use, size: Level = level) => {
    setBusy(true); setError('');
    try {await coloringApi(`sheets/${sheet.id}/draw`, 'POST', {method: by, level: size}); setAgain(false); await load();} catch (cause) {setError(said(cause));} finally {setBusy(false);}
  };
  const rename = async () => {const next = title.trim(); if (!next || next === sheet.title) return setTitle(sheet.title); try {await coloringApi(`sheets/${sheet.id}`, 'PATCH', {title: next}); setData({...data, sheet: {...sheet, title: next}});} catch (cause) {setError(said(cause));}};
  const remove = async () => {setBusy(true); try {await coloringApi(`sheets/${sheet.id}`, 'DELETE'); onBack();} catch (cause) {setError(said(cause)); setBusy(false);}};
  return <><Back onClick={onBack}>컬러링</Back><div className="clr-make">
    <div className={`clr-wall is-${sheet.shape}${drawing ? ' is-drawing' : ''}`}>{sheet.files ? <img key={sheet.files.line} src={sheet.files.line} alt={`${sheet.title} 도안`}/> : <span className="clr-blank"/>}
      {drawing && <p role="status">{sheet.drawing?.method === 'ai' ? 'AI가 선을 그리고 있어요. 30초쯤 걸려요.' : '칸을 나누고 있어요. 잠깐이면 돼요.'}</p>}</div>
    <div className="clr-side">
      <label className="clr-name">도안 이름<input value={title} maxLength={MAX_TITLE} onChange={event => setTitle(event.target.value)} onBlur={() => void rename()} onKeyDown={event => {if (event.key === 'Enter') event.currentTarget.blur();}}/></label>
      {(error || sheet.error) && !drawing && <p className="clr-bad" role="alert">{error || sheet.error}</p>}
      {drawing ? <p className="clr-lead">이 화면을 닫아도 계속 그려요. 다 되면 내가 만든 도안에 들어 있어요.</p> : options ? <>
        <Options method={use} level={level} onMethod={setMethod} onLevel={setLevel} ai={ai} block={block} disabled={busy} quota={quota}/>{(use === 'ai' || block) && <QuotaLine quota={quota}/>}
        <button type="button" className="clr-go" disabled={busy} onClick={() => void draw()}>{busy ? '그리기를 시작해요' : sheet.files ? '이렇게 다시 그리기' : '도안 만들기'}</button>{sheet.files && <button type="button" className="clr-plain" onClick={() => setAgain(false)}>지금 도안 그대로 두기</button>}
      </> : <>
        <p className="clr-note">{sheet.method === 'ai' ? '깔끔한 선그림' : '빠른 색칠판'} · {sheet.cells.toLocaleString()}칸</p>
        <div className="clr-pair"><button type="button" className="clr-plain" onClick={() => setTrying(true)}>직접 칠해 보기</button><button type="button" className="clr-plain" onClick={() => {setMethod(sheet.method ?? 'ai'); setLevel(sheet.level); setAgain(true);}}>다시 그리기</button></div>
        {sheet.method === 'ai' && <><QuotaLine quota={quota}/><p className="clr-note">{sheet.charged ? '이미 센 도안이에요. 다른 반에 나눠 줘도 더 세지 않아요.' : '나눠 줄 때 1개로 세요. 다시 그리기는 세지 않아요.'}</p></>}
        {sheet.method === 'simple' && ai && <div className="clr-more"><p>더 깔끔한 선이 필요하면 AI가 같은 사진을 새로 그려요. 사진이 AI 회사로 보내지니, 아이 얼굴이 나온 사진에는 쓰지 마세요.</p><button type="button" className="clr-plain" disabled={busy || !!block} onClick={() => void draw('ai', sheet.level)}>AI 선그림으로 바꾸기</button><QuotaLine quota={quota}/></div>}
        <GiveOut source={{sheetId: sheet.id}} title={sheet.title} give={give}/>
      </>}
      {!drawing && (sure ? <div className="clr-sure"><span>이 도안을 지울까요? 이미 나눠 준 컬러링은 그대로 남아요.</span><button type="button" disabled={busy} onClick={() => void remove()}>지우기</button><button type="button" onClick={() => setSure(false)}>그대로 두기</button></div> : <button type="button" className="clr-text" onClick={() => setSure(true)}>도안 지우기</button>)}
    </div>
  </div>{trying && sheet.files && <Desk title={sheet.title} shape={sheet.shape} line={sheet.files.line} map={sheet.files.map} backup={`/api/coloring/sheets/${sheet.id}/file`} state="연습" onClose={() => setTrying(false)}/>}</>;
}
export const ShareTask = ({taskId, title}: {taskId: string; title: string}) => <ShareButton className="clr-plain" label="아이들에게 주소 보내기" target={{title: `컬러링 · ${title}`, path: `/student/coloring?task=${taskId}`, to: 'student'}}/>;
