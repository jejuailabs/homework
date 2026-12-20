'use client';
import {useEffect, useRef, useState} from 'react';
import {CircleAlert, FileText, LoaderCircle, Paperclip, Plus, Sparkles, X} from 'lucide-react';
import {AttachButton, attachmentsStatus, removeAttachment, uploadAttachment} from '@/modules/attachments/client';
import VoiceButton from '@/modules/attachments/voice-button';
import {message, noticeApi} from './parts';
import {KIND_LABELS, MAX_FILES, MAX_ITEMS, MAX_ITEM_TEXT, NOTICE_KINDS, seoulDay, type NoticeFile, type NoticeItem, type NoticeKind, type Pupil, type Suggestion} from './policy';

export type EditorNotice = {id: string; date: string; items: NoticeItem[]; files: NoticeFile[]; targetStudentIds: string[] | null; publishAt: string; published: boolean; version: number};
type Line = NoticeItem & {key: string};
type Upload = {key: string; name: string; state: 'uploading' | 'failed' | 'ready'; id?: string; fresh: boolean; error?: string};
const GROUPS: Record<Suggestion['group'], string> = {homework: '그날 낸 숙제', due: '곧 마감', timetable: '다음 수업일 시간표', event: '다음 수업일 학교 일정'};
let serial = 0;
const nextKey = () => `n${++serial}`;
const blank = (kind: NoticeKind = 'note'): Line => ({key: nextKey(), kind, text: ''});
/** datetime-local 값은 이 기기의 시간대를 따른다. 저장은 UTC. */
const local = (ms: number) => {const at = new Date(ms); return new Date(ms - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);};
const tomorrowMorning = () => {const at = new Date(); at.setDate(at.getDate() + 1); at.setHours(8, 0, 0, 0); return local(at.getTime());};

export default function NoticeEditor({classId, students, notice, shared, onSaved, onClose}: {classId: string; students: Pupil[]; notice?: EditorNotice; shared: boolean; onSaved: (text: string) => void; onClose: () => void}) {
  const [date, setDate] = useState(notice?.date ?? seoulDay(Date.now())), [lines, setLines] = useState<Line[]>(() => notice ? notice.items.map(item => ({...item, key: nextKey()})) : [blank()]);
  const [files, setFiles] = useState<Upload[]>(() => (notice?.files ?? []).map(file => ({key: file.id, id: file.id, name: file.name, state: 'ready', fresh: false})));
  const [chosen, setChosen] = useState<string[] | null>(notice?.targetStudentIds ?? null);
  const [later, setLater] = useState(!!notice && !notice.published), [at, setAt] = useState(() => notice && !notice.published ? local(Date.parse(notice.publishAt)) : tomorrowMorning());
  const [recheck, setRecheck] = useState(false), [canAttach, setCanAttach] = useState(false), [active, setActive] = useState(0);
  const [picks, setPicks] = useState<{rows: Suggestion[]; on: Set<string>} | null>(null), [loading, setLoading] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID()), inputs = useRef(new Map<string, HTMLInputElement>()), focus = useRef(''), panel = useRef<HTMLElement>(null);
  useEffect(() => {void attachmentsStatus().then(setCanAttach); panel.current?.scrollIntoView({block: 'start', behavior: 'instant'});}, []);
  useEffect(() => {if (focus.current) {inputs.current.get(focus.current)?.focus(); focus.current = '';}}, [lines]);

  const patch = (key: string, next: Partial<Line>) => setLines(old => old.map(line => line.key === key ? {...line, ...next, ...(next.kind && next.kind !== 'homework' ? {assignmentId: undefined} : {})} : line));
  function insert(index: number, kind: NoticeKind) {
    if (lines.length >= MAX_ITEMS) {setError(`항목은 ${MAX_ITEMS}개까지 쓸 수 있어요.`); return;}
    const line = blank(kind === 'homework' ? 'note' : kind);
    focus.current = line.key; setActive(index); setLines([...lines.slice(0, index), line, ...lines.slice(index)]);
  }
  function drop(index: number) {
    if (lines.length === 1) {setLines([blank()]); return;}
    focus.current = lines[Math.max(0, index - 1) === index ? 1 : Math.max(0, index - 1)].key;
    setActive(Math.max(0, index - 1)); setLines(lines.filter((_, at) => at !== index));
  }
  /** 여러 줄을 붙여 넣으면 줄마다 한 항목이 된다. */
  function paste(event: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const rows = event.clipboardData.getData('text').split(/\r?\n/).map(row => row.replace(/^\s*(?:\d+[.)]|[-•·○●])\s*/, '').trim()).filter(Boolean);
    if (rows.length < 2) return;
    event.preventDefault();
    const added = rows.map(row => ({...blank(lines[index].kind === 'homework' ? 'note' : lines[index].kind), text: row.slice(0, MAX_ITEM_TEXT)}));
    const next = [...lines.slice(0, lines[index].text ? index + 1 : index), ...added, ...lines.slice(index + 1)];
    if (next.length > MAX_ITEMS) setError(`항목은 ${MAX_ITEMS}개까지 쓸 수 있어요. 뒤쪽은 넣지 않았어요.`);
    setLines(next.slice(0, MAX_ITEMS));
  }
  async function suggest() {
    if (picks) {setPicks(null); return;}
    setLoading(true); setError('');
    try {
      const {suggestions} = await noticeApi<{suggestions: Suggestion[]}>(`classes/${classId}/suggestions?date=${date}`), used = new Set(lines.flatMap(line => line.assignmentId ?? []));
      const rows = suggestions.filter(row => !row.item.assignmentId || !used.has(row.item.assignmentId));
      setPicks({rows, on: new Set(rows.filter(row => !row.part && row.group === 'homework').map(row => row.key))});
    } catch (cause) {setError(message(cause));} finally {setLoading(false);}
  }
  function addPicks() {
    if (!picks) return;
    const added = picks.rows.filter(row => picks.on.has(row.key)).map(row => ({...row.item, key: nextKey()})), next = [...lines.filter(line => line.text.trim()), ...added];
    if (next.length > MAX_ITEMS) {setError(`항목은 ${MAX_ITEMS}개까지 쓸 수 있어요.`); return;}
    setLines(next.length ? next : [blank()]); setPicks(null);
  }
  function attach(list: FileList) {
    const room = MAX_FILES - files.length, taken = [...list].slice(0, Math.max(0, room));
    setError(list.length > taken.length ? `파일은 ${MAX_FILES}개까지 붙일 수 있어요.` : '');
    for (const file of taken) {
      const key = nextKey(), change = (next: Partial<Upload>) => setFiles(old => old.map(item => item.key === key ? {...item, ...next} : item));
      setFiles(old => [...old, {key, name: file.name, state: 'uploading', fresh: true}]);
      uploadAttachment(file, undefined, {keepOnly: true}).then(view => change({state: 'ready', id: view.id, name: view.name})).catch(cause => change({state: 'failed', error: message(cause)}));
    }
  }
  function detach(file: Upload) {
    setFiles(old => old.filter(item => item.key !== file.key));
    // 이번에 올린 파일만 지운다. 이미 저장된 알림장에 붙어 있던 파일은 빼기만 한다.
    if (file.fresh && file.id) void removeAttachment(file.id);
  }
  async function save() {
    if (saving) return;
    const items = lines.filter(line => line.text.trim()).map(({key: _key, ...item}) => item);
    if (!items.length) {setError('알림장 내용을 한 줄 이상 적어 주세요.'); inputs.current.get(lines[0].key)?.focus(); return;}
    if (chosen && !chosen.length) {setError('받을 학생을 골라 주세요.'); return;}
    if (files.some(file => file.state === 'failed')) {setError('올리지 못한 파일이 있어요. 빼거나 다시 붙여 주세요.'); return;}
    const publish = notice?.published ? null : later ? Date.parse(at) : NaN;
    if (later && !notice?.published && !(publish! > Date.now())) {setError('예약 시각은 지금보다 뒤로 정해 주세요.'); return;}
    setSaving(true); setError('');
    const data = {classId, date, items, fileIds: files.flatMap(file => file.id ?? []), targetStudentIds: chosen, ...(notice?.published ? {} : {publishAt: later ? new Date(publish!).toISOString() : 'now'})};
    try {
      if (notice) await noticeApi(`notices/${notice.id}`, 'PATCH', {...data, version: notice.version, recheck});
      else await noticeApi('notices', 'POST', {...data, requestId: requestId.current});
      onSaved(notice ? '알림장을 고쳤어요.' : later ? '알림장을 예약했어요. 정한 시각이 되면 저절로 보여요.' : '알림장을 올렸어요. 학생 화면에 바로 보여요.');
    } catch (cause) {setError(message(cause)); setSaving(false);}
  }
  function close() {
    if (!notice && lines.some(line => line.text.trim()) && !window.confirm('쓰던 알림장이 사라져요. 닫을까요?')) return;
    onClose();
  }
  const uploading = files.some(file => file.state === 'uploading'), current = lines[Math.min(active, lines.length - 1)];
  return <section className="cn-panel cn-editor" ref={panel} aria-label={notice ? '알림장 고치기' : '새 알림장'}>
    <div className="cn-panel-head"><h2>{notice ? '알림장 고치기' : '새 알림장'}</h2><button type="button" className="ws-icon-btn" aria-label="닫기" onClick={close}><X size={20}/></button></div>
    <label className="cn-date"><span>날짜</span><input type="date" value={date} onChange={event => {if (event.target.value) {setDate(event.target.value); setPicks(null);}}}/></label>

    <ol className="cn-lines">{lines.map((line, index) => <li key={line.key}>
      <select aria-label={`${index + 1}번 종류`} className={`cn-kind is-${line.kind}`} value={line.kind} onChange={event => patch(line.key, {kind: event.target.value as NoticeKind})}>{NOTICE_KINDS.map(kind => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}</select>
      <input ref={node => {if (node) inputs.current.set(line.key, node); else inputs.current.delete(line.key);}} aria-label={`${index + 1}번 내용`} value={line.text} maxLength={MAX_ITEM_TEXT} placeholder={index === 0 ? '예: 수학 익힘 35쪽 풀어 오기' : '내용'} onFocus={() => setActive(index)} onPaste={event => paste(event, index)}
        onChange={event => patch(line.key, {text: event.target.value})} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {event.preventDefault(); insert(index + 1, line.kind);}
          if (event.key === 'Backspace' && !line.text && lines.length > 1) {event.preventDefault(); drop(index);}
        }}/>
      <button type="button" className="ws-icon-btn" aria-label={`${index + 1}번 지우기`} onClick={() => drop(index)}><X size={17}/></button>
    </li>)}</ol>

    <div className="cn-row cn-tools">
      <button type="button" className="ws-button ws-button-light" onClick={() => insert(lines.length, 'note')}><Plus size={17}/>항목</button>
      <button type="button" className="ws-button ws-button-light" onClick={() => insert(lines.length, 'supply')}><Plus size={17}/>준비물</button>
      <button type="button" className="ws-button ws-button-light" aria-expanded={!!picks} disabled={loading} onClick={() => void suggest()}>{loading ? <LoaderCircle className="ws-spin" size={17}/> : <Sparkles size={17}/>}숙제 불러오기</button>
      {canAttach && <AttachButton className="ws-button ws-button-light" label="사진·파일 붙이기" disabled={files.length >= MAX_FILES} onFiles={attach}><Paperclip size={17}/>사진·파일</AttachButton>}
      {current && <VoiceButton value={current.text} onChange={value => patch(current.key, {text: value.slice(0, MAX_ITEM_TEXT)})}/>}
    </div>
    {picks && <div className="cn-picks">
      {!picks.rows.length ? <p className="cn-quiet">이 날짜에 불러올 숙제가 없어요.</p> : <>
        {(Object.keys(GROUPS) as Suggestion['group'][]).map(group => {const rows = picks.rows.filter(row => row.group === group); return rows.length ? <fieldset key={group}><legend>{GROUPS[group]}</legend>{rows.map(row => <label key={row.key}><input type="checkbox" checked={picks.on.has(row.key)} onChange={event => setPicks(old => {if (!old) return old; const on = new Set(old.on); if (event.target.checked) on.add(row.key); else on.delete(row.key); return {...old, on};})}/><span>{row.item.text}{row.part && <small>일부 학생에게만 낸 숙제예요</small>}</span></label>)}</fieldset> : null;})}
        <button type="button" className="ws-button ws-button-primary" disabled={!picks.on.size} onClick={addPicks}>고른 {picks.on.size}개 넣기</button>
      </>}
    </div>}
    {!!files.length && <ul className="cn-uploads" aria-label="붙인 파일">{files.map(file => <li key={file.key} className={`is-${file.state}`}>{file.state === 'uploading' ? <LoaderCircle className="ws-spin" size={16}/> : file.state === 'failed' ? <CircleAlert size={16}/> : <FileText size={16}/>}<span>{file.name}{file.error && <small>{file.error}</small>}</span><button type="button" className="ws-icon-btn" aria-label={`${file.name} 빼기`} onClick={() => detach(file)}><X size={15}/></button></li>)}</ul>}

    <div className="cn-options">
      <div><h3>받는 사람</h3>
        <div className="cn-choice" role="group" aria-label="받는 사람"><button type="button" aria-pressed={!chosen} onClick={() => setChosen(null)}>반 전체</button><button type="button" aria-pressed={!!chosen} onClick={() => setChosen(old => old ?? [])}>학생 고르기</button></div>
        {chosen && <div className="cn-pupils">{students.map(student => <label key={student.id}><input type="checkbox" checked={chosen.includes(student.id)} onChange={event => setChosen(old => event.target.checked ? [...old ?? [], student.id] : (old ?? []).filter(id => id !== student.id))}/><span>{student.number} {student.name}</span></label>)}</div>}
        <p className="cn-quiet">{chosen ? '고른 학생에게만 보이고 학부모 링크에는 나오지 않아요.' : shared ? '학부모 링크에도 보여요. 학생 이름은 적지 마세요.' : '반 학생 모두에게 보여요.'}</p>
      </div>
      <div><h3>보여 주는 때</h3>
        {notice?.published ? <>
          <p className="cn-quiet">이미 나간 알림장이에요. 고치면 바로 바뀌고 “수정됨”이 붙어요.</p>
          <label className="cn-check"><input type="checkbox" checked={recheck} onChange={event => setRecheck(event.target.checked)}/><span>학생에게 다시 확인받기</span></label>
        </> : <>
          <div className="cn-choice" role="group" aria-label="보여 주는 때"><button type="button" aria-pressed={!later} onClick={() => setLater(false)}>지금</button><button type="button" aria-pressed={later} onClick={() => setLater(true)}>예약</button></div>
          {later && <input type="datetime-local" aria-label="예약 시각" value={at} min={local(Date.now())} onChange={event => setAt(event.target.value)}/>}
        </>}
      </div>
    </div>
    {error && <p className="cn-error" role="alert">{error}</p>}
    <div className="cn-row cn-end"><button type="button" className="ws-button ws-button-light" disabled={saving} onClick={close}>취소</button><button type="button" className="ws-button ws-button-primary" disabled={saving || uploading} onClick={() => void save()}>{(saving || uploading) && <LoaderCircle className="ws-spin" size={17}/>}{uploading ? '파일 올리는 중' : notice ? '고친 내용 저장' : later ? '예약하기' : '올리기'}</button></div>
  </section>;
}
