'use client';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {ArrowLeft, Check, Eye, EyeOff, LoaderCircle, Mails, PenLine, Plus, Printer, RefreshCw, Send, Trash2, Undo2, Users} from 'lucide-react';
import {classMetadataFetch} from '@/lib/class-metadata-cache';
import Paper, {FontPicker, TemplateSwatch, characterSrc, type PaperNote} from './paper';
import {message, paperApi} from './client';
import {MAX_TEXT, MAX_TITLE, TEACHER, TEMPLATES, templateOf, type PaperStatus, type Pupil, type TemplateId} from './policy';
import './ui.css';

type Classroom = {id: string; name: string};
type PaperMeta = {id: string; classId: string; title: string; template: TemplateId; anonymous: boolean; status: PaperStatus; createdAt: string; revealedAt: string | null; version: number; noteCount?: number};
type ClassList = {class: Classroom; students: Pupil[]; papers: PaperMeta[]};
type Row = {id: string; wrote: number; received: number; teacher: boolean};
type NoteRow = {id: string; fromId: string; toId: string; text: string; font: number; anonymous: boolean; hidden: boolean};
type Detail = {class: Classroom; paper: PaperMeta; students: Pupil[]; progress: {friends: number; students: Row[]; notes: number; empty: string[]; done: number}; notes: NoteRow[]};

export default function PaperTeacher() {
  const query = useSearchParams(), router = useRouter();
  const [classes, setClasses] = useState<Classroom[] | null>(null), [classId, setClassId] = useState(query.get('classId') ?? '');
  const [list, setList] = useState<ClassList | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [said, setSaid] = useState('');
  const [creating, setCreating] = useState(false), [openId, setOpenId] = useState(query.get('paper') ?? ''), [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true;
    classMetadataFetch('/api/classes').then(async response => {
      if (!response.ok) throw new Error('학급을 불러오지 못했어요.');
      const rows = (await response.json()).classes as Classroom[];
      if (!alive) return;
      setClasses(rows); setClassId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? ''); if (!rows.length) setLoading(false);
    }).catch(cause => {if (alive) {setError(message(cause)); setLoading(false);}});
    return () => {alive = false;};
  }, [reload]);
  const ready = !!classes?.some(row => row.id === classId);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!ready) return;
    setLoading(true); setError('');
    try {setList(await paperApi<ClassList>(`classes/${classId}`, 'GET', undefined, signal));}
    catch (cause) {if (!signal?.aborted) {setList(null); setError(message(cause));}} finally {if (!signal?.aborted) setLoading(false);}
  }, [classId, ready]);
  useEffect(() => {const controller = new AbortController(); void load(controller.signal); return () => controller.abort();}, [load]);
  const open = (paperId: string) => {setOpenId(paperId); setSaid(''); router.replace(`/teacher/rolling-paper?classId=${classId}${paperId ? `&paper=${paperId}` : ''}`, {scroll: false});};

  if (openId && ready) return <div className="ws rpu"><PaperDetail key={openId} paperId={openId} onBack={() => {open(''); void load();}}/></div>;
  return <div className="ws rpu">
    <header className="rpu-head">
      <div><h1>롤링페이퍼</h1><p>반 친구들이 서로에게 한마디씩. 선생님이 읽어 보고 공개하면 각자 자기 종이를 받아요.</p></div>
      <button type="button" className="ws-button ws-button-primary" disabled={!list || creating} onClick={() => {setCreating(true); setSaid('');}}><Plus size={17}/>새 롤링페이퍼</button>
    </header>
    {!!classes?.length && <label className="ws-class-select rpu-class"><Users size={18}/><select aria-label="학급" value={classId} disabled={creating} onChange={event => {setClassId(event.target.value); setList(null);}}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
    <p className="rpu-said" role="status">{said}</p>
    {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => classes ? void load() : setReload(value => value + 1)}><RefreshCw size={15}/> 다시 시도</button></div>}
    {creating && list && <CreatePanel classId={classId} count={list.students.length} onClose={() => setCreating(false)} onCreated={paperId => {setCreating(false); open(paperId);}}/>}
    {loading && !list && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>}
    {classes && !classes.length && <section className="ws-empty"><Users size={30}/><p>학급을 먼저 만들어 주세요.</p></section>}
    {list && !list.papers.length && !creating && <section className="rpu-hello">
      <img src={characterSrc('cat')} alt=""/>
      <div><h2>첫 롤링페이퍼를 만들어 볼까요?</h2><p>{list.students.length}명이 서로에게 쪽지를 쓰면, 한 사람 종이에 친구 {Math.max(0, list.students.length - 1)}명의 마음이 모여요.</p>
      <button type="button" className="ws-button ws-button-primary" onClick={() => setCreating(true)}><Plus size={17}/>새 롤링페이퍼</button></div>
    </section>}
    {list && !!list.papers.length && <div className="rpu-cards">{list.papers.map(paper => {
      const template = templateOf(paper.template), total = list.students.length * Math.max(0, list.students.length - 1);
      return <button type="button" key={paper.id} className="rpu-card" onClick={() => open(paper.id)}>
        <TemplateSwatch id={paper.template}/>
        <span className="rpu-card-body"><b>{paper.title}</b><small>{template.name} · {paper.anonymous ? '익명 쓰기 가능' : '이름 밝히고 쓰기'}</small>
          <span className={`rpu-badge is-${paper.status}`}>{paper.status === 'revealed' ? '공개됨' : '쓰는 중'}</span>
          <span className="rpu-bar" aria-label={`쪽지 ${paper.noteCount ?? 0}장`}><i style={{width: `${total ? Math.min(100, (paper.noteCount ?? 0) / total * 100) : 0}%`}}/></span>
          <small>쪽지 {paper.noteCount ?? 0}장{total ? ` / 모두 쓰면 ${total}장` : ''}</small></span>
      </button>;
    })}</div>}
  </div>;
}

function TemplatePicker({value, onChange}: {value: TemplateId; onChange: (id: TemplateId) => void}) {
  return <div className="rpu-templates" role="radiogroup" aria-label="꾸미기 모양">{TEMPLATES.map(template => (
    <button type="button" role="radio" aria-checked={value === template.id} key={template.id} className={`rpu-template${value === template.id ? ' is-on' : ''}`} onClick={() => onChange(template.id)}>
      <TemplateSwatch id={template.id}/><b>{template.name}</b><small>{template.occasion}</small>{value === template.id && <Check className="rpu-tick" size={18}/>}
    </button>))}</div>;
}

function CreatePanel({classId, count, onClose, onCreated}: {classId: string; count: number; onClose: () => void; onCreated: (paperId: string) => void}) {
  const [title, setTitle] = useState('우리 반 롤링페이퍼'), [template, setTemplate] = useState<TemplateId>('tree'), [anonymous, setAnonymous] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [requestId] = useState(() => crypto.randomUUID());
  async function save() {
    setBusy(true); setError('');
    try {onCreated((await paperApi<{id: string}>('papers', 'POST', {classId, title, template, anonymous, requestId})).id);} catch (cause) {setError(message(cause)); setBusy(false);}
  }
  return <section className="rpu-panel" aria-label="새 롤링페이퍼">
    <h2>새 롤링페이퍼</h2>
    <label className="rpu-field"><span>제목</span><input value={title} maxLength={MAX_TITLE} onChange={event => setTitle(event.target.value)} placeholder="2학기 마무리 롤링페이퍼"/></label>
    <div className="rpu-field"><span>꾸미기 모양</span><TemplatePicker value={template} onChange={setTemplate}/><small>{templateOf(template).about}. 나중에 바꿔도 쪽지는 그대로예요.</small></div>
    <label className="rpu-switch"><input type="checkbox" checked={anonymous} onChange={event => setAnonymous(event.target.checked)}/><span><b>익명으로 쓰기 허락</b><small>학생이 원하면 이름을 숨기고 쓸 수 있어요. 누가 썼는지는 선생님만 봐요.</small></span></label>
    <p className="rpu-note">학생 {count}명이 각자 친구 {Math.max(0, count - 1)}명에게 쪽지를 써요. 선생님이 공개하기 전까지는 받은 쪽지가 보이지 않아요.</p>
    {error && <p className="rpu-error" role="alert">{error}</p>}
    <div className="rpu-actions"><button type="button" className="ws-button ws-button-light" onClick={onClose}>닫기</button><button type="button" className="ws-button ws-button-primary" disabled={busy || !title.trim()} onClick={() => void save()}>{busy ? <LoaderCircle className="ws-spin" size={17}/> : <Mails size={17}/>}만들기</button></div>
  </section>;
}

function PaperDetail({paperId, onBack}: {paperId: string; onBack: () => void}) {
  const [detail, setDetail] = useState<Detail | null>(null), [error, setError] = useState(''), [said, setSaid] = useState(''), [busy, setBusy] = useState(false);
  const [who, setWho] = useState(''), [settings, setSettings] = useState(false), [printing, setPrinting] = useState<'one' | 'all' | null>(null);
  const load = useCallback(async () => {
    try {const next = await paperApi<Detail>(`papers/${paperId}`); setDetail(next); setWho(current => current && next.students.some(pupil => pupil.id === current) ? current : next.students[0]?.id ?? ''); setError('');}
    catch (cause) {setError(message(cause));}
  }, [paperId]);
  useEffect(() => {void load();}, [load]);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const timer = window.setTimeout(() => window.print(), 600);
    return () => {window.clearTimeout(timer); window.removeEventListener('afterprint', done);};
  }, [printing]);
  const people = useMemo(() => new Map((detail?.students ?? []).map(pupil => [pupil.id, pupil])), [detail]);
  if (!detail) return error ? <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => void load()}><RefreshCw size={15}/> 다시 시도</button></div> : <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>;
  const {paper, progress, students} = detail, rows = new Map(progress.students.map(row => [row.id, row])), template = templateOf(paper.template);
  const total = students.length * progress.friends, pupil = people.get(who);
  async function patch(body: object, done: string) {
    setBusy(true); setSaid('');
    try {await paperApi(`papers/${paperId}`, 'PATCH', {...body, version: paper.version}); setSaid(done); await load();} catch (cause) {setError(message(cause));} finally {setBusy(false);}
  }
  async function reveal() {
    const empty = progress.empty.map(studentId => people.get(studentId)?.name).filter(Boolean);
    const warn = empty.length ? `\n\n아직 쪽지를 하나도 못 받은 학생이 ${empty.length}명 있어요: ${empty.slice(0, 8).join(', ')}${empty.length > 8 ? ' 외' : ''}` : '';
    if (!window.confirm(`롤링페이퍼를 공개할까요? 학생마다 자기가 받은 쪽지를 볼 수 있고, 더는 쓸 수 없어요.${warn}`)) return;
    await patch({status: 'revealed'}, '공개했어요. 학생들이 자기 롤링페이퍼를 볼 수 있어요.');
  }
  async function remove() {
    if (!window.confirm(`"${paper.title}"을(를) 지울까요? 학생 화면에서도 사라져요.`)) return;
    try {await paperApi(`papers/${paperId}`, 'DELETE'); onBack();} catch (cause) {setError(message(cause));}
  }
  async function hide(note: NoteRow) {
    try {await paperApi(`papers/${paperId}/notes/${note.id}`, 'PATCH', {hidden: !note.hidden}); await load();} catch (cause) {setError(message(cause));}
  }
  const notesFor = (studentId: string, withControls: boolean): PaperNote[] => detail.notes.filter(note => note.toId === studentId && note.fromId !== TEACHER).map(note => {
    const author = people.get(note.fromId);
    return {key: note.id, text: note.text, font: note.font, hidden: withControls && note.hidden, from: author ? {name: `${author.name}${note.anonymous ? ' (익명)' : ''}`, character: author.character} : null,
      extra: withControls ? <button type="button" className="rpu-hide" onClick={event => {event.stopPropagation(); void hide(note);}}>{note.hidden ? <><Eye size={13}/>다시 보이기</> : <><EyeOff size={13}/>숨기기</>}</button> : undefined};
  }).filter(note => withControls || !note.hidden);
  const teacherOf = (studentId: string) => detail.notes.find(note => note.fromId === TEACHER && note.toId === studentId) ?? null;
  const paperFor = (target: Pupil, withControls: boolean) => {
    const notes = notesFor(target.id, withControls), teacher = teacherOf(target.id);
    return <Paper key={target.id} template={paper.template} title={paper.title} recipient={target} teacher={teacher} notes={notes}
      stat={`${detail.class.name} · 친구 ${notes.filter(note => !note.hidden).length}명${teacher ? ' + 선생님' : ''}`} empty="아직 이 친구에게 온 쪽지가 없어요."/>;
  };
  return <>
    <div className="rpu-no-print">
      <button type="button" className="rpu-back" onClick={onBack}><ArrowLeft size={17}/>롤링페이퍼 목록</button>
      <header className="rpu-head">
        <div><h1>{paper.title}</h1><p>{detail.class.name} · {template.name} · {paper.anonymous ? '익명 쓰기 가능' : '이름 밝히고 쓰기'} · <span className={`rpu-badge is-${paper.status}`}>{paper.status === 'revealed' ? '공개됨' : '쓰는 중'}</span></p></div>
        <div className="rpu-actions">
          {paper.status === 'writing'
            ? <button type="button" className="ws-button ws-button-primary" disabled={busy} onClick={() => void reveal()}><Send size={17}/>공개하기</button>
            : <button type="button" className="ws-button ws-button-light" disabled={busy} onClick={() => window.confirm('다시 쓰기를 받을까요? 학생들이 받은 쪽지가 다시 가려져요.') && void patch({status: 'writing'}, '다시 쓰기를 받고 있어요.')}><Undo2 size={17}/>다시 쓰기 받기</button>}
          <button type="button" className="ws-button ws-button-light" aria-expanded={settings} onClick={() => setSettings(!settings)}><PenLine size={17}/>꾸미기·설정</button>
          <button type="button" className="ws-button ws-button-light" onClick={() => setPrinting('all')}><Printer size={17}/>모두 인쇄</button>
          <button type="button" className="ws-button ws-button-light rpu-danger" onClick={() => void remove()}><Trash2 size={17}/>지우기</button>
        </div>
      </header>
      <p className="rpu-said" role="status">{said}</p>
      {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => {setError(''); void load();}}><RefreshCw size={15}/> 다시 불러오기</button></div>}
      {settings && <SettingsPanel paper={paper} busy={busy} onSave={(body, done) => void patch(body, done).then(() => setSettings(false))}/>}
      <section className="rpu-progress" aria-label="쓰기 현황">
        <div className="rpu-stats">
          <div><b>{progress.notes}</b><span>쓴 쪽지{total ? ` / ${total}` : ''}</span></div>
          <div><b>{progress.done}</b><span>친구 모두에게 쓴 학생</span></div>
          <div className={progress.empty.length ? 'is-warn' : ''}><b>{progress.empty.length}</b><span>아직 못 받은 학생</span></div>
          <div><b>{progress.students.filter(row => row.teacher).length}</b><span>선생님 한마디</span></div>
        </div>
        <span className="rpu-bar is-big"><i style={{width: `${total ? progress.notes / total * 100 : 0}%`}}/></span>
        <div className="rpu-roster" role="list">{students.map(student => {
          const row = rows.get(student.id)!;
          return <button type="button" role="listitem" key={student.id} className={`rpu-kid${who === student.id ? ' is-on' : ''}${row.received === 0 ? ' is-empty' : ''}`} onClick={() => setWho(student.id)} aria-pressed={who === student.id}>
            <img src={characterSrc(student.character)} alt=""/><b>{student.number}. {student.name}</b>
            <small>받음 {row.received} · 씀 {row.wrote}/{progress.friends}</small>{row.teacher && <Check className="rpu-kid-t" size={14} aria-label="선생님 한마디 있음"/>}
          </button>;
        })}</div>
      </section>
      {pupil && <section className="rpu-preview" aria-label={`${pupil.name} 롤링페이퍼`}>
        <TeacherNote key={`${pupil.id}-${teacherOf(pupil.id)?.text ?? ''}`} paperId={paperId} pupil={pupil} note={teacherOf(pupil.id)} onSaved={async text => {setSaid(text); await load();}} onError={setError}/>
        <div className="rpu-preview-head"><h2>{pupil.name}의 롤링페이퍼</h2><button type="button" className="ws-button ws-button-light" onClick={() => setPrinting('one')}><Printer size={16}/>이 종이 인쇄</button></div>
        <p className="rpu-hint">흐리게 보이는 쪽지는 숨긴 쪽지예요. 학생에게는 보이지 않아요. 익명 쪽지도 선생님에게는 쓴 사람이 보여요.</p>
        {paperFor(pupil, true)}
      </section>}
    </div>
    {printing && <div className="rpu-print">{(printing === 'one' && pupil ? [pupil] : students).map(student => <div key={student.id} className="rpu-print-page">{paperFor(student, false)}</div>)}</div>}
  </>;
}

function SettingsPanel({paper, busy, onSave}: {paper: PaperMeta; busy: boolean; onSave: (body: object, done: string) => void}) {
  const [title, setTitle] = useState(paper.title), [template, setTemplate] = useState(paper.template), [anonymous, setAnonymous] = useState(paper.anonymous);
  return <section className="rpu-panel" aria-label="꾸미기와 설정">
    <label className="rpu-field"><span>제목</span><input value={title} maxLength={MAX_TITLE} onChange={event => setTitle(event.target.value)}/></label>
    <div className="rpu-field"><span>꾸미기 모양</span><TemplatePicker value={template} onChange={setTemplate}/></div>
    <label className="rpu-switch"><input type="checkbox" checked={anonymous} onChange={event => setAnonymous(event.target.checked)}/><span><b>익명으로 쓰기 허락</b><small>끄면 앞으로 쓰는 쪽지는 이름이 보여요. 이미 익명으로 쓴 쪽지는 그대로예요.</small></span></label>
    <div className="rpu-actions"><button type="button" className="ws-button ws-button-primary" disabled={busy || !title.trim()} onClick={() => onSave({title, template, anonymous}, '바꿨어요.')}><Check size={17}/>저장</button></div>
  </section>;
}

function TeacherNote({paperId, pupil, note, onSaved, onError}: {paperId: string; pupil: Pupil; note: {text: string; font: number} | null; onSaved: (said: string) => Promise<void>; onError: (error: string) => void}) {
  const [text, setText] = useState(note?.text ?? ''), [font, setFont] = useState(note?.font ?? 0), [busy, setBusy] = useState(false);
  async function save(remove = false) {
    setBusy(true);
    try {
      await paperApi(`papers/${paperId}/teacher/${pupil.id}`, remove ? 'DELETE' : 'PUT', remove ? undefined : {text, font});
      await onSaved(remove ? '선생님 한마디를 지웠어요.' : `${pupil.name}에게 선생님 한마디를 남겼어요.`);
    } catch (cause) {onError(message(cause));} finally {setBusy(false);}
  }
  return <div className="rpu-tnote">
    <label htmlFor="rpu-tnote"><b>{pupil.name}에게 선생님 한마디</b><small>{[...text].length}/{MAX_TEXT}</small></label>
    <textarea id="rpu-tnote" value={text} maxLength={MAX_TEXT} rows={2} onChange={event => setText(event.target.value)} placeholder="한 해 동안 고마웠던 점을 적어 주세요."/>
    <div className="rpu-row"><FontPicker value={font} onChange={setFont}/><span className="rpu-grow"/>
      {note && <button type="button" className="ws-button ws-button-light" disabled={busy} onClick={() => void save(true)}>지우기</button>}
      <button type="button" className="ws-button ws-button-primary" disabled={busy || !text.trim()} onClick={() => void save()}>{busy ? <LoaderCircle className="ws-spin" size={16}/> : <Check size={16}/>}남기기</button></div>
  </div>;
}
