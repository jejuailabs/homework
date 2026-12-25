'use client';
import {useState} from 'react';
import {CornerDownLeft, LoaderCircle, Pencil, Undo2} from 'lucide-react';
import VoiceButton from '@/modules/attachments/voice-button';
import {call, message, seoulToday, shortDate} from './api';
import {firstDay, moveRule, repeatText} from './repeat';
import {RepeatFields} from './repeat-fields';
import {eventBody, parseQuickLine, type QuickLine} from './quick-line';
import {CALENDAR_KINDS, CALENDAR_KIND_LABELS, type CalendarKind} from './types';

type Saved = {as: QuickLine['as']; id: string; text: string; date: string | null};
async function todoCall<T>(path: string, init: {method?: string; body?: object}): Promise<T> {
  const response = await fetch(`/api/teacher-notebook/${path}`, {cache: 'no-store', method: init.method ?? 'POST', headers: {'Content-Type': 'application/json'}, ...(init.body ? {body: JSON.stringify(init.body)} : {})});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '처리하지 못했어요.');
  return data as T;
}

/**
 * 한 줄 적기: one sentence becomes a schedule entry or a to-do. What was read shows under the box while typing, and can be
 * changed before saving. `canTodo` is false where the to-do list is not open to this teacher; everything is then a schedule entry.
 */
export function QuickLineBox({canTodo, onSaved}: {canTodo: boolean; onSaved: (saved: {as: QuickLine['as']; date: string | null}) => void}) {
  const today = seoulToday();
  const [text, setText] = useState(''), [change, setChange] = useState<Partial<QuickLine>>({}), [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState<Saved | null>(null);
  const read = parseQuickLine(text, today), line = read && {...read, ...change};
  const as = !line || !canTodo ? 'event' : line.as;
  // A schedule entry always needs a day: one that was not written is today.
  const date = line ? line.date || (as === 'event' ? today : null) : null, endDate = line && date ? (line.endDate && line.endDate > date ? line.endDate : date) : null;
  // Changing the rule by hand can move the first day.
  const first = line?.repeat && date ? firstDay(line.repeat, date) ?? date : date;
  const words = line ? (as === 'todo' ? line.todoText : line.title) : '';
  const badTime = !!line && as === 'event' && !!line.time && !!line.endTime && date === endDate && line.endTime <= line.time;
  const limit = as === 'todo' ? 200 : 120, tooLong = words.length > limit;
  // Rewriting the sentence starts the reading over, so an old correction never sticks to new words.
  const write = (value: string) => {setText(value.slice(0, 240)); setChange({}); setError(''); if (value) setSaved(null); else setFixing(false);};
  const fix = (value: Partial<QuickLine>) => setChange({...change, ...value});

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!line || !words || busy || badTime || tooLong) return;
    setBusy(true); setError('');
    try {
      let id: string;
      if (as === 'todo') id = (await todoCall<{todo: {id: string}}>('todos', {body: {text: words, due: date, done: false}})).todo.id;
      else id = (await call<{event: {id: string}}>('calendar', {body: eventBody({title: words, kind: line.kind, date: date!, endDate: endDate!, time: line.time, endTime: line.endTime, repeat: line.repeat})})).event.id;
      const day = as === 'event' ? first : date;
      write(''); setSaved({as, id, text: words, date: day}); onSaved({as, date: day});
    } catch (e) {setError(message(e));} finally {setBusy(false);}
  }
  async function undo() {
    if (!saved) return;
    setBusy(true); setError('');
    try {
      if (saved.as === 'todo') await todoCall(`todos/${saved.id}`, {method: 'DELETE'}); else await call(`calendar/${saved.id}`, {method: 'DELETE'});
      setSaved(null); onSaved({as: saved.as, date: saved.date});
    } catch (e) {setError(message(e));} finally {setBusy(false);}
  }

  const when = line && (as === 'todo'
    ? date ? `${shortDate(date)}까지` : '기한 없음'
    : `${line.repeat ? `${repeatText(line.repeat, date!)} · 첫날 ` : ''}${shortDate(first!)}${endDate !== date ? ` ~ ${shortDate(endDate!)}` : ''} ${line.time ? `${line.time}${line.endTime ? `~${line.endTime}` : ''}` : '하루 종일'}`);
  return <form className="wsp-card wsp-quick" onSubmit={save} aria-label="한 줄 적기">
    <div className="wsp-quick-line">
      <input aria-label="한 줄 적기" placeholder="한 줄 적기: 내일 3시 학년 협의" value={text} onChange={e => write(e.target.value)} enterKeyHint="done" autoComplete="off"/>
      <VoiceButton value={text} onChange={write}/>
      <button className="button primary" disabled={busy || !words || badTime || tooLong}>{busy ? <LoaderCircle className="spin" size={16}/> : <CornerDownLeft size={16}/>}넣기</button>
    </div>
    {line && <div className="wsp-quick-read">
      {canTodo && <div className="segmented wsp-seg" role="group" aria-label="넣을 곳">{(['event', 'todo'] as const).map(value => <button type="button" key={value} className={as === value ? 'selected' : ''} aria-pressed={as === value} onClick={() => fix({as: value})}>{value === 'event' ? '일정' : '할 일'}</button>)}</div>}
      <p aria-live="polite"><b>{when}</b>{as === 'event' && <span className={`wsp-kind kind-${line.kind}`}>{CALENDAR_KIND_LABELS[line.kind]}</span>}<span>{words || '무슨 일인지 적어 주세요'}</span></p>
      <button type="button" className="nb-link" aria-expanded={fixing} onClick={() => setFixing(!fixing)}><Pencil size={13}/>{fixing ? '접기' : '고치기'}</button>
    </div>}
    {line && fixing && <div className="wsp-quick-fix">
      <label className="is-wide">내용<input value={words} maxLength={limit} onChange={e => fix(as === 'todo' ? {todoText: e.target.value} : {title: e.target.value})}/></label>
      <label>{as === 'todo' ? '기한' : '날짜'}<input type="date" value={date ?? ''} onChange={e => fix({date: e.target.value || null, ...(endDate === date ? {endDate: e.target.value || null} : {}), ...(line.repeat && date && e.target.value ? {repeat: moveRule(line.repeat, date, e.target.value)} : {})})}/></label>
      {as === 'event' && <>
        <label>끝 날짜<input type="date" value={endDate ?? ''} min={date ?? undefined} onChange={e => fix({endDate: e.target.value || null, ...(e.target.value > date! && !line.endTime ? {time: null} : {})})}/></label>
        <label>시작 시각<input type="time" value={line.time ?? ''} onChange={e => fix({time: e.target.value || null, ...(e.target.value ? {} : {endTime: null})})}/></label>
        <label>끝 시각<input type="time" value={line.endTime ?? ''} disabled={!line.time} onChange={e => fix({endTime: e.target.value || null})}/></label>
        <label>종류<select value={line.kind} onChange={e => fix({kind: e.target.value as CalendarKind})}>{CALENDAR_KINDS.map(kind => <option key={kind} value={kind}>{CALENDAR_KIND_LABELS[kind]}</option>)}</select></label>
        <RepeatFields date={date!} value={line.repeat} onChange={repeat => fix({repeat})}/>
      </>}
    </div>}
    {line && date && date < today && <p className="wsp-quick-note">지난 날짜예요. 맞는지 확인해 주세요.</p>}
    {line && (as === 'todo' ? line.repeat || line.unread : line.unread && !line.repeat) && <p className="wsp-quick-note">{as === 'todo' ? '할 일은 반복되지 않아요. 이번 한 번만 들어가요.' : '반복을 읽지 못해 이번 한 번만 들어가요. 고치기에서 반복을 고를 수 있어요.'}</p>}
    {tooLong && <p className="wsp-error" role="alert">{limit}자까지 적을 수 있어요.</p>}
    {badTime && <p className="wsp-error" role="alert">끝 시각이 시작보다 뒤여야 해요.</p>}
    {error && <p className="wsp-error" role="alert">{error}</p>}
    {saved && <p className="wsp-quick-saved" role="status"><span>{saved.date ? `${shortDate(saved.date)} ` : ''}{saved.as === 'todo' ? '할 일' : '일정'}에 넣었어요: <b>{saved.text}</b></span><button type="button" className="nb-link" disabled={busy} onClick={() => void undo()}><Undo2 size={13}/>되돌리기</button></p>}
  </form>;
}
