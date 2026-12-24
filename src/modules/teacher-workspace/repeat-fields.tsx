'use client';
import {firstDay, isLastWeek, nthOf, repeatInput, repeatText} from './repeat';
import {seoulToday, shortDate} from './api';
import type {RepeatRule} from './types';

const DAYS: [number, string][] = [[1, '월'], [2, '화'], [3, '수'], [4, '목'], [5, '금'], [6, '토'], [0, '일']];
/** The last day of February ends the school year; from March on it is next year's. */
export function schoolYearEnd(today: string) {
  const year = Number(today.slice(0, 4)) + (today.slice(5) > '02-31' ? 1 : 0);
  return new Date(Date.UTC(year, 2, 0)).toISOString().slice(0, 10);
}
const keyOf = (rule: RepeatRule | null) => rule ? `${rule.unit}:${rule.every}` : '';
const CHOICES: Record<string, string> = {'': '반복 안 함', 'week:1': '매주', 'week:2': '격주', 'month:1': '매달', 'month:12': '매년'};

/** How often an event comes back. `date` is the day it starts on, which decides the weekday and the day of the month offered. */
export function RepeatFields({date, value, onChange}: {date: string; value: RepeatRule | null; onChange: (rule: RepeatRule | null) => void}) {
  const key = keyOf(value), choices = key in CHOICES ? CHOICES : {...CHOICES, [key]: value!.unit === 'week' ? `${value!.every}주마다` : `${value!.every}달마다`};
  const until = value?.until ?? null, make = (rule: object) => onChange(repeatInput({...rule, until: until && until >= date ? until : null}, date));
  function pick(next: string) {
    if (!next) {onChange(null); return;}
    const [unit, every] = next.split(':');
    make({...(value && value.unit === unit ? value : {}), unit, every: Number(every)});
  }
  const monthly = value?.unit === 'month' ? value : null, last = date.slice(5, 7) !== nextDay(date).slice(5, 7);
  // Every way of naming this date within its month, plus the rule as it stands if it names another.
  const options = monthly ? [...new Map([monthly, ...[{day: Number(date.slice(8))}, ...(last ? [{day: 31}] : []), ...(nthOf(date) > 0 ? [{nth: nthOf(date)}] : []), ...(isLastWeek(date) ? [{nth: -1}] : [])]
    .map(on => repeatInput({unit: 'month', every: monthly.every, ...on}, date)!)].map(rule => ({...rule, until})).map(rule => [repeatText(rule, date, false), rule])).entries()] : [];
  const first = value && firstDay(value, date);
  const weekly = value?.unit === 'week' ? value : null;
  return <div className="wsp-repeat">
    <label>반복<select value={key} onChange={e => pick(e.target.value)}>{Object.entries(choices).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    {weekly && <div className="wsp-repeat-days" role="group" aria-label="반복할 요일">{DAYS.map(([day, label]) => {const on = weekly.days.includes(day); return <button key={day} type="button" className={on ? 'is-on' : ''} aria-pressed={on} aria-label={`${label}요일`} onClick={() => {const days = on ? weekly.days.filter(item => item !== day) : [...weekly.days, day]; if (days.length) make({...weekly, days});}}>{label}</button>;})}</div>}
    {monthly && <label>날<select value={repeatText(monthly, date, false)} onChange={e => onChange(options.find(([text]) => text === e.target.value)![1])}>{options.map(([text]) => <option key={text}>{text}</option>)}</select></label>}
    {value && first !== date && <p className="wsp-quick-note">{first ? `첫날은 ${shortDate(first)}이에요.` : '끝나는 날까지 반복되는 날이 없어요.'}</p>}
    {value && <div className="wsp-repeat-end"><label>끝나는 날<input type="date" min={date} value={until ?? ''} onChange={e => onChange({...value, until: e.target.value || null})}/></label>
      {until ? <button type="button" className="nb-link" onClick={() => onChange({...value, until: null})}>끝 없이</button> : <><small>비워 두면 계속돼요</small>{schoolYearEnd(seoulToday()) >= date && <button type="button" className="nb-link" onClick={() => onChange({...value, until: schoolYearEnd(seoulToday())})}>이번 학년 말까지</button>}</>}</div>}
  </div>;
}
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
