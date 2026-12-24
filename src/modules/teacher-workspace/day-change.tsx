'use client';
import {useEffect, useRef, useState} from 'react';
import {ArrowUpDown, Ban, LoaderCircle, RotateCcw, X} from 'lucide-react';
import {call, message, shortDate} from './api';
import {weekKeyOf} from './shared';
import {daySlots, schoolDay} from './timetable-view';
import type {Timetable, TimetableSlot} from './types';

type Row = {text: string; note: string; classId: string | null};
const PERIODS = [1, 2, 3, 4, 5, 6, 7];
export const cellText = (slot?: {subject: string; room?: string}) => !slot ? '' : slot.room ? `${slot.subject}(${slot.room})` : slot.subject;
const at = (slots: TimetableSlot[], day: number, period: number) => daySlots(slots, day).find(slot => slot.period === period);
const same = (a: Row, b: Row) => a.text.trim() === b.text.trim() && a.note.trim() === b.note.trim() && a.classId === b.classId;

/**
 * 오늘만 시간표: change the lessons of one date. The weekly table is shown as the reference and is never written here.
 * Only the periods the teacher touched are sent, so a change made on another device stays.
 */
export default function DayChange({initialDate, onClose, onSaved}: {initialDate: string; onClose: () => void; onSaved: (table: Timetable, date: string) => void}) {
  const [date, setDate] = useState(initialDate), [table, setTable] = useState<Timetable | null>(null), [rows, setRows] = useState<Record<number, Row>>({}), [first, setFirst] = useState<Record<number, Row>>({});
  const [picked, setPicked] = useState<number | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const day = date ? schoolDay(date) : 0, close = useRef<HTMLButtonElement>(null);
  useEffect(() => {close.current?.focus();}, []);
  useEffect(() => {
    let alive = true;
    setTable(null); setPicked(null); setError('');
    if (!day) return;
    call<Timetable>(`timetable/${weekKeyOf(date)}`).then(next => {
      if (!alive) return;
      const cells = next.days.find(item => item.date === date)?.cells ?? [];
      const start = Object.fromEntries(PERIODS.map(period => {
        const slot = at(next.slots, day, period);
        return [period, {text: cellText(slot), note: cells.find(cell => cell.period === period)?.note ?? '', classId: slot?.classId ?? null}];
      }));
      setTable(next); setRows(start); setFirst(start);
    }).catch(e => {if (alive) setError(message(e));});
    return () => {alive = false;};
  }, [date, day]);

  const usual = (period: number): Row => {const slot = table ? at(table.regular, day, period) : undefined; return {text: cellText(slot), note: '', classId: slot?.classId ?? null};};
  const put = (period: number, patch: Partial<Row>) => setRows(old => ({...old, [period]: {...old[period], ...patch}}));
  function swap(period: number) {
    if (picked === null) {setPicked(period); return;}
    if (picked !== period) setRows(old => ({...old, [picked]: {...old[period], note: old[picked].note}, [period]: {...old[picked], note: old[period].note}}));
    setPicked(null);
  }
  const touched = table ? PERIODS.filter(period => !same(rows[period], first[period])) : [], changed = table ? PERIODS.filter(period => !same(rows[period], usual(period))) : [];
  async function save() {
    setBusy(true); setError('');
    try {
      const restore = touched.filter(period => same(rows[period], usual(period))), cells = touched.filter(period => !restore.includes(period)).map(period => ({period, ...rows[period]}));
      onSaved(await call<Timetable>(`timetable/${weekKeyOf(date)}/days/${date}`, {body: {cells, restore}}), date);
    } catch (e) {setError(message(e)); setBusy(false);}
  }
  const leave = () => {if (!busy && (!touched.length || confirm('저장하지 않은 변경이 있어요. 닫을까요?'))) onClose();};
  const move = (next: string) => {if (!touched.length || confirm('저장하지 않은 변경이 있어요. 다른 날로 갈까요?')) setDate(next);};

  return <div className="wsp-dialog" role="dialog" aria-modal="true" aria-label="오늘만 시간표" onKeyDown={e => {if (e.key === 'Escape') leave();}}><div className="wsp-dialog-card">
    <div className="wsp-row"><h3>오늘만 시간표</h3><button ref={close} type="button" className="icon-button" onClick={leave} aria-label="닫기"><X size={18}/></button></div>
    <p className="wsp-muted">보결이나 수업 교체처럼 하루만 달라질 때 써요. 고른 날에만 바뀌고, 매주 시간표는 그대로예요.</p>
    <label className="wsp-once-date"><span>날짜</span><input type="date" value={date} disabled={busy} onChange={e => move(e.target.value)}/>{day > 0 && <b>{shortDate(date)}</b>}</label>
    {!day ? <p className="wsp-muted">월요일부터 금요일까지 고를 수 있어요.</p> : !table ? !error && <p className="wsp-muted"><LoaderCircle className="spin" size={16}/> 불러오는 중…</p> : <>
      {picked !== null && <p className="wsp-tt-note" role="status">{picked}교시와 바꿀 교시의 화살표를 눌러 주세요.</p>}
      <ol className="wsp-once">{PERIODS.map(period => {
        const row = rows[period], base = usual(period), isChanged = changed.includes(period);
        return <li key={period} className={[isChanged ? 'is-changed' : '', picked === period ? 'is-picked' : ''].filter(Boolean).join(' ')}>
          <b>{period}</b>
          <input value={row.text} maxLength={80} disabled={busy} placeholder="수업 없음" aria-label={`${period}교시 과목`} onChange={e => put(period, {text: e.target.value})}/>
          <button type="button" className="icon-button" disabled={busy} aria-pressed={picked === period} onClick={() => swap(period)} aria-label={`${period}교시를 다른 교시와 바꾸기`} title="다른 교시와 바꾸기"><ArrowUpDown size={16}/></button>
          {isChanged ? <button type="button" className="icon-button" disabled={busy} onClick={() => put(period, base)} aria-label={`${period}교시 원래대로`} title="원래대로"><RotateCcw size={16}/></button>
            : <button type="button" className="icon-button" disabled={busy || !row.text} onClick={() => put(period, {text: ''})} aria-label={`${period}교시 수업 없음`} title="수업 없음"><Ban size={16}/></button>}
          {isChanged && <div><small>원래 {base.text || '수업 없음'}</small><input value={row.note} maxLength={60} disabled={busy} placeholder="메모(선택) 예: 보결" aria-label={`${period}교시 메모`} onChange={e => put(period, {note: e.target.value})}/></div>}
        </li>;
      })}</ol>
    </>}
    {error && <p className="wsp-error" role="alert">{error}</p>}
    <div className="wsp-actions wsp-once-save">
      {changed.length > 0 && <button type="button" className="button soft" disabled={busy} onClick={() => {setPicked(null); setRows(Object.fromEntries(PERIODS.map(period => [period, usual(period)])));}}><RotateCcw size={15}/>모두 원래대로</button>}
      <button type="button" className="button primary" disabled={busy || !touched.length} onClick={() => void save()}>{busy && <LoaderCircle className="spin" size={16}/>}{day > 0 ? `${shortDate(date)}만 저장` : '저장'}</button>
    </div>
  </div></div>;
}
