'use client';
import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {Check, ChevronLeft, ChevronRight, ClipboardCheck, LoaderCircle, NotebookPen, Pencil, Plus, Printer, StickyNote, Table, Trash2, X} from 'lucide-react';
import {BerryPending, call, message, seoulToday, shortDate, weekdayOf} from '@/modules/teacher-workspace/api';
import {addDays} from '@/modules/teacher-workspace/shared';
import type {LessonEntry, TimetableSlot} from '@/modules/teacher-workspace/types';
import {dayCall, savesDone, track} from './client';
import {NoteField} from './note-field';
import {ATTENDANCE, ATTENDANCE_LABELS, HOMEWORK_LABELS, MAX_COLUMNS, MAX_COLUMN_NAME, MAX_MARK_NOTE, MAX_MEMO, REASONS, REASON_LABELS, applyPatch, attendanceCounts, columnsFor, nextAttendance, type CheckColumn, type DayHomework, type DayNotice, type DayPatch, type DayRecord, type DayStudent, type HomeworkState, type Mark, type Reason} from './policy';
import {DayPrint} from './print';
import './styles.css';

export type Sheet = {class: {id: string; name: string}; date: string; students: DayStudent[]; record: DayRecord; columns: CheckColumn[]; homework: DayHomework[]; moreHomework: number; notices: DayNotice[] | null; slots: TimetableSlot[]; entries: LessonEntry[]};
type ClassRow = {id: string; name: string; year: number};
const LAST_CLASS = 'class-day:class';
const HOMEWORK_MARKS: Record<HomeworkState, string> = {none: '–', submitted: '○', done: '◎', revision: '△'};
const NOTICE_KINDS: Record<string, string> = {note: '알림', supply: '준비물', homework: '숙제'};

/** 교실 하루: pick a class and a date; the sheet below holds that day's lessons, attendance, checks, homework and notices. */
export function ClassDayTab() {
  const today = seoulToday();
  const [classes, setClasses] = useState<ClassRow[] | null>(null), [classId, setClassId] = useState(''), [date, setDate] = useState(today), [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    dayCall<{classes: ClassRow[]}>('').then(data => {
      if (!alive) return;
      let last = '';
      try {last = localStorage.getItem(LAST_CLASS) ?? '';} catch {}
      setClasses(data.classes); setClassId(data.classes.some(row => row.id === last) ? last : data.classes[0]?.id ?? '');
    }).catch(e => {if (alive) setError(message(e));});
    return () => {alive = false;};
  }, []);
  const choose = (id: string) => {setClassId(id); try {localStorage.setItem(LAST_CLASS, id);} catch {}};
  return <section className="wsp-panel cd">
    <div className="wsp-toolbar">
      <div className="wsp-nav"><button type="button" className="icon-button" onClick={() => setDate(addDays(date, -1))} aria-label="전날"><ChevronLeft size={18}/></button><strong>{shortDate(date)}</strong><button type="button" className="icon-button" onClick={() => setDate(addDays(date, 1))} aria-label="다음 날"><ChevronRight size={18}/></button></div>
      <div className="cd-pick">
        <input type="date" aria-label="날짜" value={date} onChange={e => {if (e.target.value) setDate(e.target.value);}}/>
        {date !== today && <button type="button" className="button soft" onClick={() => setDate(today)}>오늘</button>}
        {classes && classes.length > 1 && <select aria-label="학급" value={classId} onChange={e => choose(e.target.value)}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>}
      </div>
    </div>
    {error && <p className="wsp-error" role="alert">{error}</p>}
    {!classes ? !error && <p className="wsp-muted"><LoaderCircle className="spin" size={16}/> 불러오는 중…</p> : !classId ? <div className="wsp-card"><p className="wsp-muted">학급을 만들면 출결과 과제를 한 장에서 볼 수 있어요.</p><Link className="button primary" href="/teacher/homework?action=class">학급 만들러 가기</Link></div> : <DaySheet key={`${classId}|${date}`} classId={classId} date={date}/>}
  </section>;
}

function DaySheet({classId, date}: {classId: string; date: string}) {
  const path = `/${classId}/${date}`;
  const [sheet, setSheet] = useState<Sheet | null>(null), [error, setError] = useState(''), [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [managing, setManaging] = useState(false), [printing, setPrinting] = useState(false);
  // Taps are shown at once and sent together a moment later. What is waiting here is always newer than the server.
  const queue = useRef<{attendance: Record<string, Mark | null>; checks: Map<string, {column: string; studentId: string; on: boolean}>}>({attendance: {}, checks: new Map()});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), busy = useRef(false);
  const waiting = () => Object.keys(queue.current.attendance).length > 0 || queue.current.checks.size > 0;
  const overlay = useCallback((record: DayRecord) => applyPatch(record, {attendance: queue.current.attendance, checks: [...queue.current.checks.values()]}), []);
  const load = useCallback(async () => {
    await savesDone();
    const data = await dayCall<Sheet>(path);
    setSheet({...data, record: overlay(data.record)});
  }, [path, overlay]);
  useEffect(() => {
    let alive = true;
    load().catch(e => {if (alive) setError(message(e));});
    // Back on this screen after using another: take what changed meanwhile.
    const back = () => {if (document.visibilityState === 'visible' && !busy.current) load().catch(() => {});};
    document.addEventListener('visibilitychange', back);
    return () => {alive = false; document.removeEventListener('visibilitychange', back);};
  }, [load]);
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (busy.current || !waiting()) return;
    const sent = queue.current, patch: DayPatch = {};
    if (Object.keys(sent.attendance).length) patch.attendance = sent.attendance;
    if (sent.checks.size) patch.checks = [...sent.checks.values()];
    queue.current = {attendance: {}, checks: new Map()};
    busy.current = true; setStatus('saving');
    try {
      const {record} = await track(dayCall<{record: DayRecord}>(path, patch));
      setSheet(old => old && {...old, record: overlay(record)}); setStatus('saved'); setError('');
    } catch (e) {
      // Put it back under anything tapped since, so nothing is lost and the next save carries it.
      queue.current = {attendance: {...sent.attendance, ...queue.current.attendance}, checks: new Map([...sent.checks, ...queue.current.checks])};
      setStatus('failed'); setError(message(e));
      return;
    } finally {busy.current = false;}
    if (waiting()) timer.current = setTimeout(() => void flush(), 100);
  }, [path, overlay]);
  useEffect(() => {const leave = () => void flush(); window.addEventListener('pagehide', leave); return () => {window.removeEventListener('pagehide', leave); leave();};}, [flush]);
  const later = () => {clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 700); setSheet(old => old && {...old, record: overlay(old.record)});};
  const mark = (studentId: string, value: Mark | null) => {queue.current.attendance[studentId] = value; later();};
  const check = (column: string, ids: string[], on: boolean) => {for (const studentId of ids) queue.current.checks.set(`${column}|${studentId}`, {column, studentId, on}); later();};

  async function saveMemo(text: string, before: string) {
    const {record} = await dayCall<{record: DayRecord}>(path, {memo: {text, before}});
    setSheet(old => old && {...old, record: overlay(record)}); setStatus('saved');
  }
  async function saveLesson(entry: LessonEntry | undefined, slot: {period?: number; subject: string}, note: string, before: string) {
    const {entries} = await dayCall<{entries: LessonEntry[]}>(`${path}/lesson`, {...(entry ? {id: entry.id} : {}), ...(slot.period ? {period: slot.period} : {}), subject: entry?.subject ?? slot.subject, note, before});
    setSheet(old => old && {...old, entries}); setStatus('saved');
  }
  async function print() {await flush(); await savesDone(); setPrinting(true);}

  if (!sheet) return error ? <p className="wsp-error" role="alert">{error}</p> : <p className="wsp-muted"><LoaderCircle className="spin" size={16}/> 불러오는 중…</p>;
  const {students, record, homework, notices, slots, entries} = sheet, columns = columnsFor(sheet.columns, record), counts = attendanceCounts(record, students);
  const used = new Set<string>();
  const lessons = slots.map(slot => {const entry = entries.find(row => row.period === slot.period && !used.has(row.id)); if (entry) used.add(entry.id); return {key: `p${slot.period}`, slot, entry};});
  const extra = entries.filter(entry => !used.has(entry.id));
  return <>
    <div className="cd-bar">
      <p className="cd-counts">{ATTENDANCE.filter(kind => kind === 'present' || counts[kind]).map(kind => <span key={kind} className={`cd-count is-${kind}`}>{ATTENDANCE_LABELS[kind]} <b>{counts[kind]}</b></span>)}</p>
      <span className="cd-status" role="status">{status === 'saving' ? '저장 중…' : status === 'saved' ? '저장했어요' : status === 'failed' ? '저장하지 못했어요' : '적으면 바로 저장돼요'}</span>
      <button type="button" className="button soft" onClick={() => void print()}><Printer size={15}/>인쇄</button>
    </div>
    {error && <p className="wsp-error" role="alert">{error} {waiting() && <button type="button" className="cd-link" onClick={() => void flush()}>다시 저장</button>}</p>}
    <div className="cd-top">
      <div className="wsp-card cd-lessons">
        <h3><Table size={16}/>수업</h3>
        {entries.some(entry => entry.pending) && <BerryPending onConfirm={() => call<{entries: LessonEntry[]}>(`lessons/${date}/confirm`, {body: {}}).then(day => setSheet(old => old && {...old, entries: day.entries}))}/>}
        {!lessons.length && !extra.length && <p className="wsp-muted">이 날은 시간표에 수업이 없어요.</p>}
        <ol>
          {lessons.map(({key, slot, entry}) => <li key={key}>
            <b>{slot.period}</b><div className="cd-subject"><strong>{entry?.subject ?? slot.subject}</strong>{slot.once && <i className="wsp-once-tag">오늘만</i>}{entry?.unit && <span className="wsp-unit">{entry.unit}</span>}{(slot.room || slot.note) && <small>{[slot.room, slot.note].filter(Boolean).join(' · ')}</small>}</div>
            <NoteField value={entry?.note ?? ''} label={`${slot.period}교시 수업 메모`} placeholder="무엇을 했나요?" max={500} onSave={(note, before) => saveLesson(entry, slot, note, before)}/>
          </li>)}
          {extra.map(entry => <li key={entry.id}>
            <b>{entry.period ?? '·'}</b><div className="cd-subject"><strong>{entry.subject}</strong>{entry.unit && <span className="wsp-unit">{entry.unit}</span>}</div>
            <NoteField value={entry.note} label={`${entry.subject} 수업 메모`} max={500} onSave={(note, before) => saveLesson(entry, entry, note, before)}/>
          </li>)}
        </ol>
      </div>
      <div className="cd-side">
        <div className="wsp-card"><h3><StickyNote size={16}/>업무 메모</h3><NoteField value={record.memo} label="업무 메모" placeholder="오늘 있었던 일, 챙길 일" rows={4} max={MAX_MEMO} onSave={saveMemo}/></div>
        {notices && <div className="wsp-card cd-notice">
          <div className="wsp-row"><h3><NotebookPen size={16}/>알림장</h3><Link className="cd-link" href="/teacher/notices">{notices.length ? '알림장 열기' : '알림장 쓰기'}</Link></div>
          {!notices.length ? <p className="wsp-muted">이 날 알림장이 없어요.</p> : notices.map(notice => <div key={notice.id}>
            <ul>{notice.items.map((item, index) => <li key={index}><small>{NOTICE_KINDS[item.kind] ?? '알림'}</small>{item.text}</li>)}</ul>
            <p className="wsp-muted">{notice.published ? `${notice.total}명 중 ${notice.read}명 확인` : '아직 나가지 않았어요'}{notice.files > 0 && ` · 파일 ${notice.files}개`}</p>
          </div>)}
        </div>}
      </div>
    </div>
    <div className="wsp-card cd-roster">
      <div className="wsp-row"><h3><ClipboardCheck size={16}/>출결과 확인<small>{students.length}명</small></h3><button type="button" className="button soft" onClick={() => setManaging(true)}>{columns.length ? <Pencil size={14}/> : <Plus size={14}/>}확인 칸</button></div>
      <p className="wsp-muted">출결은 누를 때마다 출석 → 결석 → 지각 → 조퇴 → 결과로 바뀌어요.{homework.length > 0 && ' 과제는 지금 낸 상태를 보여 줘요.'}</p>
      {!students.length ? <p className="wsp-muted">명단에 학생을 넣으면 여기에 나와요.</p> : <div className="cd-scroll"><table>
        <thead><tr><th scope="col" className="cd-name">이름</th><th scope="col" className="cd-att">출결</th>
          {columns.map(column => {const all = students.every(student => record.checks[column.id]?.includes(student.id)); return <th scope="col" key={column.id}><span>{column.name}</span><button type="button" className="cd-link" aria-label={`${column.name} ${all ? '모두 지우기' : '모두 확인'}`} onClick={() => check(column.id, students.map(student => student.id), !all)}>{all ? '모두 지움' : '모두'}</button></th>;})}
          {homework.map(task => {const list = Object.values(task.states); return <th scope="col" key={task.id} className="cd-hw"><Link href={`/teacher/homework?classId=${classId}&assignmentId=${task.id}`} title={task.title}>{task.title}</Link><small>{task.dueToday ? '오늘 마감' : '오늘 낸 숙제'} · {list.filter(state => state !== 'none').length}/{list.length}</small></th>;})}
        </tr></thead>
        <tbody>{students.map(student => {const now = record.attendance[student.id], kind = now?.status ?? 'present', next = nextAttendance(kind); return <tr key={student.id} className={now ? 'is-marked' : ''}>
          <th scope="row" className="cd-name"><small>{student.number || ''}</small>{student.name}</th>
          <td className="cd-att"><div>
            <button type="button" className={`cd-mark is-${kind}`} aria-label={`${student.name} ${ATTENDANCE_LABELS[kind]}, 누르면 ${ATTENDANCE_LABELS[next]}`} onClick={() => mark(student.id, next === 'present' ? null : {...now, status: next})}>{ATTENDANCE_LABELS[kind]}</button>
            {now && <><select aria-label={`${student.name} 사유`} value={now.reason ?? ''} onChange={e => mark(student.id, {...now, reason: (e.target.value || undefined) as Reason | undefined})}><option value="">사유</option>{REASONS.map(reason => <option key={reason} value={reason}>{REASON_LABELS[reason]}</option>)}</select>
              <MarkNote label={`${student.name} 출결 메모`} value={now.note ?? ''} onChange={note => mark(student.id, {...now, note})}/></>}
          </div></td>
          {columns.map(column => {const on = !!record.checks[column.id]?.includes(student.id); return <td key={column.id}><button type="button" className={`cd-box${on ? ' is-on' : ''}`} aria-pressed={on} aria-label={`${student.name} ${column.name}`} onClick={() => check(column.id, [student.id], !on)}>{on && <Check size={18}/>}</button></td>;})}
          {homework.map(task => {const state = task.states[student.id]; return <td key={task.id} className={`cd-hw is-${state ?? 'off'}`} title={state ? HOMEWORK_LABELS[state] : '받지 않은 숙제'}>{state ? <><span aria-hidden="true">{HOMEWORK_MARKS[state]}</span><small>{HOMEWORK_LABELS[state]}</small></> : ''}</td>;})}
        </tr>;})}</tbody>
      </table></div>}
      {sheet.moreHomework > 0 && <p className="wsp-muted">과제가 {sheet.moreHomework}개 더 있어요. 숙제 메뉴에서 볼 수 있어요.</p>}
    </div>
    {managing && <ColumnsDialog classId={classId} columns={sheet.columns} onChange={next => setSheet(old => old && {...old, columns: next})} onClose={() => setManaging(false)}/>}
    {printing && <DayPrint sheet={{...sheet, columns}} title={`${sheet.class.name} · ${Number(date.slice(0, 4))}년 ${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 (${weekdayOf(date)})`} onDone={() => setPrinting(false)}/>}
  </>;
}

/** Keeps the space just typed at the end, which the saved note does not have. */
function MarkNote({label, value, onChange}: {label: string; value: string; onChange: (note: string) => void}) {
  const [text, setText] = useState(value);
  return <input aria-label={label} placeholder="메모" maxLength={MAX_MARK_NOTE} value={text.trim() === value.trim() ? text : value} onChange={e => {setText(e.target.value); onChange(e.target.value);}}/>;
}

function ColumnsDialog({classId, columns, onChange, onClose}: {classId: string; columns: CheckColumn[]; onChange: (columns: CheckColumn[]) => void; onClose: () => void}) {
  const shown = columns.filter(column => !column.hidden);
  const [name, setName] = useState(''), [names, setNames] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function change(body: object) {
    setBusy(true); setError('');
    try {onChange((await track(dayCall<{columns: CheckColumn[]}>(`/${classId}/columns`, body))).columns); return true;} catch (e) {setError(message(e)); return false;} finally {setBusy(false);}
  }
  const rename = (column: CheckColumn) => {const next = (names[column.id] ?? column.name).trim(); if (next && next !== column.name) void change({action: 'rename', id: column.id, name: next});};
  return <div className="wsp-dialog" role="dialog" aria-modal="true" aria-label="확인 칸"><div className="wsp-dialog-card">
    <div className="wsp-row"><h3>확인 칸</h3><button type="button" className="icon-button" onClick={onClose} aria-label="닫기"><X size={18}/></button></div>
    <p className="wsp-muted">우유, 가정통신문, 일기처럼 날마다 확인할 것을 {MAX_COLUMNS}개까지 두세요. 칸을 빼도 지난 날의 표시는 남아요.</p>
    {shown.length > 0 && <ul className="cd-columns">{shown.map(column => <li key={column.id}><input aria-label={`${column.name} 이름`} value={names[column.id] ?? column.name} maxLength={MAX_COLUMN_NAME} disabled={busy} onChange={e => setNames({...names, [column.id]: e.target.value})} onBlur={() => rename(column)}/><button type="button" className="icon-button" disabled={busy} aria-label={`${column.name} 빼기`} onClick={() => void change({action: 'hide', id: column.id})}><Trash2 size={15}/></button></li>)}</ul>}
    <form className="cd-add" onSubmit={async e => {e.preventDefault(); if (name.trim() && await change({action: 'add', name})) setName('');}}><input aria-label="새 확인 칸" placeholder="새 칸 이름" value={name} maxLength={MAX_COLUMN_NAME} onChange={e => setName(e.target.value)}/><button className="button primary" disabled={busy || !name.trim() || shown.length >= MAX_COLUMNS}><Plus size={15}/>더하기</button></form>
    {error && <p className="wsp-error" role="alert">{error}</p>}
  </div></div>;
}
