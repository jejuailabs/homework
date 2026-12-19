'use client';

import {useEffect, useState} from 'react';
import Link from 'next/link';
import {dayLabel, hourLabel, hoursLabel, presetPeriod, seoulDay, stampLabel, trendLabel, type HomeworkCell, type HomeworkPreset, type HomeworkReport, type HomeworkTrend, type ReportPupil} from '@/lib/homework-report';
import {cellLabel} from '@/lib/homework-report-print';
import '@/styles/homework-report.css';

export type Period = {from: string; to: string};
export const today = () => seoulDay(new Date().toISOString());

/** Loads one report; a newer request or leaving the page cancels the older one. `url` null waits. */
export function useHomeworkReport(url: string | null) {
  const [state, setState] = useState<{url: string; report?: HomeworkReport; className?: string; error?: string} | null>(null), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, {cache: 'no-store', signal: controller.signal}).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      setState(response.ok && data.report ? {url, report: data.report, className: data.className} : {url, error: data.error || 'REQUEST_FAILED'});
    }).catch(() => {if (!controller.signal.aborted) setState({url, error: 'REQUEST_FAILED'});});
    return () => controller.abort();
  }, [url, attempt]);
  const current = state?.url === url ? state : null;
  return {report: current?.report, className: current?.className, error: current?.error, loading: !!url && !current, retry: () => {setState(null); setAttempt(value => value + 1);}};
}

const presets: [HomeworkPreset, string, string][] = [['week', '이번 주', 'This week'], ['month', '이번 달', 'This month'], ['lastMonth', '지난달', 'Last month'], ['term', '이번 학기', 'This term'], ['all', '전체', 'All']];
export function PeriodPicker({value, onChange, en, custom = true}: {value: Period; onChange: (period: Period) => void; en: boolean; custom?: boolean}) {
  const now = today();
  // On the first day of a week, month or term two presets mean the same days; only one may look chosen.
  const active = presets.find(([key]) => {const period = presetPeriod(key, now); return period.from === value.from && period.to === value.to;})?.[0];
  return <div className="hr-period">
    <div className="hr-chips" role="group" aria-label={en ? 'Period' : '기간'}>{presets.map(([key, ko, english]) => <button type="button" key={key} aria-pressed={active === key} onClick={() => onChange(presetPeriod(key, now))}>{en ? english : ko}</button>)}</div>
    {custom && <div className="hr-dates"><input type="date" aria-label={en ? 'From' : '시작일'} value={value.from} onChange={event => {const from = event.target.value; if (from) onChange({from, to: from > value.to ? from : value.to});}}/><span aria-hidden="true">~</span><input type="date" aria-label={en ? 'To' : '종료일'} value={value.to} onChange={event => {const to = event.target.value; if (to) onChange({to, from: to < value.from ? to : value.from});}}/></div>}
  </div>;
}

export function Tile({label, value, note}: {label: string; value: string | number; note?: string}) {
  return <div className="hr-tile"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

type Bar = {key: string; label: string; value: number; detail: string};
/** One series of columns. The line under the title names the bar being pointed at or tapped; a hidden list carries every value. */
export function Columns({title, bars, top, hint, everyLabel = 1}: {title: string; bars: Bar[]; top: number; hint: string; everyLabel?: number}) {
  const [active, setActive] = useState<string | null>(null), shown = bars.find(bar => bar.key === active);
  return <figure className="hr-chart" onMouseLeave={() => setActive(null)}>
    <figcaption><strong>{title}</strong><span aria-hidden="true">{shown ? shown.detail : hint}</span></figcaption>
    <div className="hr-columns" aria-hidden="true">{bars.map((bar, index) => <div key={bar.key} className={`hr-column${bar.key === active ? ' is-active' : ''}`} onMouseEnter={() => setActive(bar.key)} onClick={() => setActive(bar.key)}>
      <span className="hr-column-plot"><i style={{height: `${bar.value / Math.max(top, 1) * 100}%`}}/></span><small>{index % everyLabel === 0 ? bar.label : ''}</small></div>)}</div>
    <ul className="hr-sr">{bars.map(bar => <li key={bar.key}>{bar.detail}</li>)}</ul>
  </figure>;
}
export function TrendChart({trend, unit, en}: {trend: HomeworkTrend[]; unit: 'week' | 'month'; en: boolean}) {
  const name = (key: string) => unit === 'month' ? trendLabel(key, en) : en ? `Week of ${trendLabel(key, true)}` : `${trendLabel(key).replace('~', '')}부터 한 주`;
  const bars = trend.slice(-12).map(row => ({key: row.key, label: trendLabel(row.key, en), value: row.rate, detail: en ? `${name(row.key)}: ${row.submitted} of ${row.total} (${row.rate}%)` : `${name(row.key)}: ${row.total}건 중 ${row.submitted}건 (${row.rate}%)`}));
  return <Columns title={en ? `Handed in by ${unit}` : unit === 'week' ? '주별 완료율' : '월별 완료율'} bars={bars} top={100} hint={en ? `Latest ${trend[trend.length - 1].rate}%` : `가장 최근 ${trend[trend.length - 1].rate}%`}/>;
}

export const glyph = (cell: Pick<HomeworkCell, 'state' | 'review'>) => cell.review === 'revision' ? '↻' : {done: '○', late: '△', missing: '✕', open: '·'}[cell.state];
export const tone = (cell: Pick<HomeworkCell, 'state' | 'review'>) => `hr-is-${cell.review === 'revision' ? 'revision' : cell.state}`;
export function StateChip({cell, en}: {cell: Pick<HomeworkCell, 'state' | 'review'>; en: boolean}) {
  return <span className={`hr-chip ${tone(cell)}`}><b aria-hidden="true">{glyph(cell)}</b>{cellLabel(cell, en)}</span>;
}

/** One pupil's own record: the teacher opens it from the class table, the pupil sees it as their page. No comparison with anyone. */
export function PupilRecord({pupil, report, en, classId}: {pupil: ReportPupil; report: HomeworkReport; en: boolean; classId?: string}) {
  // `classId` is only passed on the teacher's screen.
  const w = (ko: string, english: string) => en ? english : ko, {counts} = pupil, student = !classId;
  const [limit, setLimit] = useState(20), [leftLimit, setLeftLimit] = useState(8);
  const records = [...pupil.cells].reverse(), unsent = records.filter(cell => cell.at === null);
  // What can still be handed in comes first; homework that was put away is only a record.
  const left = [...unsent.filter(cell => !report.homework[cell.task].archived), ...unsent.filter(cell => report.homework[cell.task].archived)];
  if (!records.length) return <section className="ws-empty"><p>{w('이 기간에 받은 숙제가 없어요. 다른 기간을 골라 보세요.', 'No homework in this period. Try another one.')}</p></section>;
  return <div>
    <div className="hr-tiles">
      <Tile label={w('낸 숙제', 'Handed in')} value={`${counts.submitted}/${counts.total}`} note={`${counts.rate}%`}/>
      <Tile label={w('안 낸 숙제', 'Not handed in')} value={left.length} note={counts.missing ? w(`마감 지남 ${counts.missing}`, `${counts.missing} past the deadline`) : undefined}/>
      <Tile label={w('내기까지 보통', 'Typical time to hand in')} value={hoursLabel(counts.medianHours, en)} note={w('숙제가 나온 때부터', 'since it was given')}/>
      <Tile label={w('주로 내는 때', 'Usual time')} value={pupil.usualHour === null ? '–' : hourLabel(pupil.usualHour, en)} note={counts.late ? w(`마감 뒤에 냄 ${counts.late}`, `${counts.late} after the deadline`) : undefined}/>
    </div>
    <section className="hr-panel"><h2>{student ? w('아직 안 낸 숙제', 'Still to hand in') : w('안 낸 숙제', 'Not handed in')}<span>{left.length}</span></h2>
      {!left.length ? <p className="hr-quiet">{student ? w('다 냈어요! 정말 멋져요.', 'All done. Great work!') : w('이 기간에 안 낸 숙제가 없어요.', 'Nothing is missing in this period.')}</p>
        : <ul className="hr-list">{left.slice(0, leftLimit).map(cell => {const task = report.homework[cell.task]; return <li key={task.id}>
          <span className="hr-list-main"><strong>{task.title}</strong><small>{w(`${dayLabel(task.createdAt)}에 나온 숙제`, `Given ${dayLabel(task.createdAt)}`)}{task.dueAt && ` · ${w('마감', 'due')} ${stampLabel(task.dueAt)}`}</small></span>
          {task.archived ? <span className="hr-tag">{w('지난 숙제', 'Put away')}</span> : student ? <Link className="hr-go" href="/student#student-tasks">{w('하러 가기', 'Do it')}</Link> : <StateChip cell={cell} en={en}/>}</li>;})}</ul>}
      {left.length > leftLimit && <button type="button" className="ws-button ws-button-light hr-more" onClick={() => setLeftLimit(value => value + 40)}>{w(`더 보기 (${left.length - leftLimit})`, `Show more (${left.length - leftLimit})`)}</button>}
    </section>
    {pupil.trend.length > 1 && <section className="hr-panel"><TrendChart trend={pupil.trend} unit={report.unit} en={en}/></section>}
    <section className="hr-panel"><h2>{w('숙제 기록', 'Homework record')}<span>{records.length}</span></h2>
      <ul className="hr-list">{records.slice(0, limit).map(cell => {const task = report.homework[cell.task]; return <li key={task.id}>
        <time dateTime={task.createdAt}>{dayLabel(task.createdAt)}</time>
        <span className="hr-list-main"><strong>{classId && !task.archived ? <Link href={`/teacher/homework?classId=${encodeURIComponent(classId)}&assignmentId=${encodeURIComponent(task.id)}`}>{task.title}</Link> : task.title}</strong><small>{cell.at ? w(`${stampLabel(cell.at)} 제출 · ${hoursLabel(cell.hours)} 만에`, `Handed in ${stampLabel(cell.at)} · after ${hoursLabel(cell.hours, true)}`) : w('제출 기록 없음', 'No hand-in')}</small></span>
        <StateChip cell={cell} en={en}/></li>;})}</ul>
      {records.length > limit && <button type="button" className="ws-button ws-button-light hr-more" onClick={() => setLimit(value => value + 40)}>{w(`더 보기 (${records.length - limit})`, `Show more (${records.length - limit})`)}</button>}
    </section>
    <p className="hr-note">{w('걸린 시간은 숙제가 나온 때부터 처음 낸 때까지예요. 학교에 있던 시간과 잠잔 시간도 들어가요.', 'Time runs from when homework was given to the first hand-in. It includes school and sleep.')}</p>
  </div>;
}
