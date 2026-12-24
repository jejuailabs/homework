'use client';
import {useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import type {Sheet} from './day';
import {ATTENDANCE, ATTENDANCE_LABELS, attendanceCounts, markText, type DayStudent} from './policy';

const HOMEWORK: Record<string, string> = {none: '', submitted: '○', done: '◎', revision: '△'};
/** Inside the 10mm page margins of an A4 sheet, in CSS pixels (96 per inch), with a little room to spare. */
const PAGE_HEIGHT = 1036;

/** The day on one A4 page. It is laid out off screen first and shrunk when it runs longer than the page. */
export function DayPrint({sheet, title, onDone}: {sheet: Sheet; title: string; onDone: () => void}) {
  const root = useRef<HTMLDivElement>(null), done = useRef(onDone);
  useEffect(() => {done.current = onDone;});
  useEffect(() => {
    const box = root.current!, html = document.documentElement, style = document.createElement('style');
    style.textContent = '@page{size:A4 portrait;margin:10mm}';
    document.head.append(style); html.classList.add('cd-printing');
    const height = box.scrollHeight;
    if (height > PAGE_HEIGHT) box.style.setProperty('zoom', String(Math.max(.45, PAGE_HEIGHT / height)));
    let over = false;
    const finish = () => {if (over) return; over = true; done.current();};
    window.addEventListener('afterprint', finish);
    const start = setTimeout(() => window.print(), 60);
    return () => {clearTimeout(start); window.removeEventListener('afterprint', finish); html.classList.remove('cd-printing'); style.remove();};
  }, []);
  const {students, record, columns, homework, notices, slots, entries} = sheet, counts = attendanceCounts(record, students);
  const wide = columns.length + homework.length > 6, half = Math.ceil(students.length / 2);
  const groups = wide || students.length < 16 ? [students] : [students.slice(0, half), students.slice(half)];
  const rows = [...slots.map(slot => ({period: slot.period as number | undefined, subject: slot.subject, note: entries.filter(entry => entry.period === slot.period).map(entry => [entry.unit && `[${entry.unit}]`, entry.note].filter(Boolean).join(' ')).filter(Boolean).join(' / ')})),
    ...entries.filter(entry => !slots.some(slot => slot.period === entry.period)).map(entry => ({period: entry.period, subject: entry.subject, note: [entry.unit && `[${entry.unit}]`, entry.note].filter(Boolean).join(' ')}))].sort((a, b) => (a.period ?? 99) - (b.period ?? 99));
  const table = (list: DayStudent[], index: number) => <table key={index}><thead><tr><th>번호</th><th>이름</th><th className="cdp-att">출결</th>{columns.map(column => <th key={column.id}>{column.name}</th>)}{homework.map((task, at) => <th key={task.id}>과제{at + 1}</th>)}</tr></thead>
    <tbody>{list.map(student => <tr key={student.id}><td>{student.number || ''}</td><td>{student.name}</td><td className="cdp-att">{record.attendance[student.id] ? markText(record.attendance[student.id]) : ''}</td>{columns.map(column => <td key={column.id}>{record.checks[column.id]?.includes(student.id) ? '✓' : ''}</td>)}{homework.map(task => <td key={task.id}>{task.states[student.id] ? HOMEWORK[task.states[student.id]] : '/'}</td>)}</tr>)}</tbody></table>;
  return createPortal(<div className="cd-print" ref={root} aria-hidden="true">
    <header><h1>교실 하루</h1><p>{title}</p><p>{ATTENDANCE.filter(kind => kind === 'present' || counts[kind]).map(kind => `${ATTENDANCE_LABELS[kind]} ${counts[kind]}`).join(' · ')}</p></header>
    <h2>수업</h2>
    <table className="cdp-lessons"><tbody>{rows.length ? rows.map((row, index) => <tr key={index}><td>{row.period ? `${row.period}교시` : ''}</td><td>{row.subject}</td><td>{row.note}</td></tr>) : <tr><td colSpan={3}>수업 없음</td></tr>}</tbody></table>
    <h2>출결과 확인</h2>
    <div className="cdp-students">{groups.map(table)}</div>
    {homework.length > 0 && <p className="cdp-key">{homework.map((task, index) => `과제${index + 1}: ${task.title}`).join(' · ')} (○ 냄, ◎ 확인함, △ 다시, / 해당 없음)</p>}
    {!!notices?.length && <><h2>알림장</h2><ul>{notices.flatMap(notice => notice.items.map((item, index) => <li key={`${notice.id}${index}`}>{item.text}</li>))}</ul></>}
    <h2>업무 메모</h2><div className="cdp-memo">{record.memo}</div>
  </div>, document.body);
}
