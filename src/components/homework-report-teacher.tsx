'use client';

import {useEffect, useState} from 'react';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {useLocale} from 'next-intl';
import {ArrowLeft, ChevronLeft, ChevronRight, Download, LoaderCircle, Printer, RefreshCw, Users} from 'lucide-react';
import {classMetadataFetch} from '@/lib/class-metadata-cache';
import {dayLabel, hourLabel, hoursLabel, presetPeriod, stampLabel, type HomeworkReport} from '@/lib/homework-report';
import {classHomeworkHtml, homeworkCsv, openPrintout, pupilHomeworkHtml} from '@/lib/homework-report-print';
import {Columns, PeriodPicker, PupilRecord, StateChip, Tile, TrendChart, glyph, today, tone, useHomeworkReport, type Period} from './homework-report-parts';

type Classroom = {id: string; name: string};
/** Homework columns shown at once; the newest page comes first. */
const PAGE = 20;

export default function HomeworkReportTeacher() {
  const en = useLocale() === 'en', w = (ko: string, english: string) => en ? english : ko, query = useSearchParams();
  const [classes, setClasses] = useState<Classroom[] | null>(null), [classId, setClassId] = useState(query.get('classId') || ''), [failed, setFailed] = useState(false), [reload, setReload] = useState(0);
  const [period, setPeriod] = useState<Period>(() => presetPeriod('month', today())), [pupilId, setPupilId] = useState(''), [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let alive = true;
    classMetadataFetch('/api/classes').then(async response => {
      if (!response.ok) throw Error();
      const rows = (await response.json()).classes as Classroom[];
      if (!alive) return;
      setFailed(false); setClasses(rows); setClassId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? '');
    }).catch(() => {if (alive) setFailed(true);});
    return () => {alive = false;};
  }, [reload]);
  // Wait for the class list: a class id from an old link must not be asked for first.
  const ready = !!classes && classes.some(row => row.id === classId);
  const {report, className = '', error, loading, retry} = useHomeworkReport(ready ? `/api/homework-report?classId=${encodeURIComponent(classId)}&from=${period.from}&to=${period.to}` : null);
  const pupil = report?.students.find(row => row.id === pupilId);
  const print = () => {if (report) setBlocked(!openPrintout(pupil ? pupilHomeworkHtml(pupil, report, className, en) : classHomeworkHtml(report, className, en), en));};
  const openPupil = (id: string) => {setPupilId(id); window.scrollTo({top: 0, behavior: 'instant'});};
  function saveCsv() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([homeworkCsv(report, en)], {type: 'text/csv;charset=utf-8'})), link = document.createElement('a');
    link.href = url; link.download = `${className || 'class'}_${w('숙제리포트', 'homework')}_${report.from}_${report.to}.csv`.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_'); link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="ws hr">
    {pupil ? <button type="button" className="hr-back" onClick={() => openPupil('')}><ArrowLeft size={17}/>{w('우리 반 전체로', 'Back to the class')}</button> : <Link className="hr-back" href={classId ? `/teacher/homework?classId=${encodeURIComponent(classId)}` : '/teacher/homework'}><ArrowLeft size={17}/>{w('숙제로 돌아가기', 'Back to homework')}</Link>}
    <header className="hr-head"><h1>{pupil ? w(`${pupil.number}번 ${pupil.name}`, `${pupil.number}. ${pupil.name}`) : w('숙제 리포트', 'Homework report')}</h1>
      <div className="hr-actions">{!pupil && <button type="button" className="ws-button ws-button-light" disabled={!report?.homework.length} onClick={saveCsv}><Download size={16}/>{w('엑셀용 파일', 'Spreadsheet')}</button>}<button type="button" className="ws-button ws-button-primary" disabled={!report?.homework.length} onClick={print}><Printer size={16}/>{w('인쇄 · PDF', 'Print · PDF')}</button></div></header>
    <div className="hr-filters">
      {!!classes?.length && <label className="ws-class-select"><Users size={18}/><select aria-label={w('학급', 'Class')} value={classId} onChange={event => {setClassId(event.target.value); setPupilId('');}}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
      <PeriodPicker value={period} onChange={setPeriod} en={en}/>
    </div>
    {blocked && <div className="ws-alert" role="alert">{w('인쇄 창이 막혔어요. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.', 'Allow pop-ups for this site, then print again.')}</div>}
    {(failed || error) && <div className="ws-alert" role="alert">{error && error !== 'REQUEST_FAILED' && !en ? error : w('리포트를 불러오지 못했어요.', 'Could not load the report.')}<button onClick={() => failed ? setReload(value => value + 1) : retry()}><RefreshCw size={15}/> {w('다시 시도', 'Try again')}</button></div>}
    {(loading || (!classes && !failed)) && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>{w('불러오는 중', 'Loading')}</div>}
    {classes && !classes.length && <section className="ws-empty"><Users size={30}/><p>{w('학급을 먼저 만들어 주세요.', 'Create a class first.')}</p></section>}
    {report && (pupil ? <PupilRecord key={pupil.id + period.from + period.to} pupil={pupil} report={report} en={en} classId={classId}/>
      : !report.homework.length ? <section className="ws-empty"><p>{w('이 기간에 낸 숙제가 없어요. 기간을 넓혀 보세요.', 'No homework in this period. Try a longer one.')}</p></section>
      : <ClassView key={classId + period.from + period.to} report={report} en={en} classId={classId} onPupil={openPupil}/>)}
  </div>;
}

function ClassView({report, en, classId, onPupil}: {report: HomeworkReport; en: boolean; classId: string; onPupil: (id: string) => void}) {
  const w = (ko: string, english: string) => en ? english : ko, {counts} = report;
  const [page, setPage] = useState(0), [order, setOrder] = useState<'number' | 'rate'>('number'), [picked, setPicked] = useState<{pupil: string; task: number} | null>(null);
  const lastPage = Math.max(0, Math.ceil(report.homework.length / PAGE) - 1), end = report.homework.length - page * PAGE, start = Math.max(0, end - PAGE);
  const columns = report.homework.slice(start, end).map((task, index) => ({task, index: start + index})).reverse();
  const students = order === 'number' ? report.students : [...report.students].sort((a, b) => (a.counts.rate ?? 101) - (b.counts.rate ?? 101) || a.number - b.number);
  const byId = new Map(report.students.map(row => [row.id, row])), peak = Math.max(...report.hours), peakHour = report.hours.indexOf(peak);
  const chosen = picked && byId.get(picked.pupil), chosenCell = chosen?.cells.find(cell => cell.task === picked?.task), chosenTask = picked && report.homework[picked.task];
  return <>
    <div className="hr-tiles">
      <Tile label={w('완료율', 'Handed in')} value={counts.rate === null ? '–' : `${counts.rate}%`} note={w(`숙제 ${report.homework.length}개 · ${counts.submitted}/${counts.total}`, `${report.homework.length} homeworks · ${counts.submitted}/${counts.total}`)}/>
      <Tile label={w('안 낸 숙제', 'Not handed in')} value={counts.missing + counts.open} note={w(`마감 지남 ${counts.missing} · 아직 ${counts.open}`, `${counts.missing} past due · ${counts.open} not yet`)}/>
      <Tile label={w('내기까지 보통', 'Typical time to hand in')} value={hoursLabel(counts.medianHours, en)} note={w('숙제가 나온 때부터 · 중앙값', 'since it was given · median')}/>
      <Tile label={w('검사 대기', 'To check')} value={counts.waiting} note={counts.revision ? w(`다시 하기 ${counts.revision}`, `${counts.revision} to redo`) : undefined}/>
    </div>
    {report.withDeadline < report.homework.length && <p className="hr-note">{report.withDeadline ? w(`숙제 ${report.homework.length}개 중 ${report.withDeadline}개에 마감일이 있어요. 늦게 냄과 안 냄은 마감일이 있는 숙제만 가려요.`, `${report.withDeadline} of ${report.homework.length} homeworks have a deadline. Late and missed are only known for those.`) : w('마감일이 있는 숙제가 없어서 늦게 냄과 안 냄은 가리지 않았어요. 숙제에 마감일을 넣으면 여기에 나와요.', 'None of these has a deadline, so late and missed are not shown. Add a deadline to see them.')}</p>}
    {report.watch.length > 0 && <section className="hr-panel"><h2>{w('챙겨 볼 학생', 'Worth a look')}<span>{report.watch.length}</span></h2>
      <p className="hr-quiet">{w('기간 마지막 2주의 완료율이 70%보다 낮거나, 그 전보다 20%p 넘게 떨어진 학생이에요.', 'Under 70% in the last two weeks of this period, or down 20 points or more.')}</p>
      <ul className="hr-watch">{report.watch.map(row => {const student = byId.get(row.id)!; return <li key={row.id}><button type="button" onClick={() => onPupil(row.id)}><strong>{student.number}. {student.name}</strong><span>{w(`${row.recentTotal}개 중 ${row.recentSubmitted}개 냄`, `${row.recentSubmitted} of ${row.recentTotal} handed in`)}</span>{row.earlierRate !== null && <small>{row.earlierRate}% → {row.recentRate}%</small>}</button></li>;})}</ul></section>}
    <section className="hr-panel">
      <div className="hr-panel-head"><h2 id="hr-matrix-title">{w('학생별 숙제 표', 'Students and homework')}</h2><div className="hr-chips" role="group" aria-label={w('정렬', 'Order')}><button type="button" aria-pressed={order === 'number'} onClick={() => setOrder('number')}>{w('번호순', 'By number')}</button><button type="button" aria-pressed={order === 'rate'} onClick={() => setOrder('rate')}>{w('완료율 낮은순', 'Lowest first')}</button></div></div>
      <div className="hr-legend">{([{state: 'done', review: null}, {state: 'late', review: null}, {state: 'missing', review: null}, {state: 'open', review: null}, {state: 'done', review: 'revision'}] as const).map(cell => <StateChip key={cell.state + cell.review} cell={cell} en={en}/>)}</div>
      <p className="hr-picked" aria-live="polite">{chosen && chosenCell && chosenTask ? <><strong>{chosen.number}. {chosen.name}</strong> · {chosenTask.archived ? chosenTask.title : <Link href={`/teacher/homework?classId=${encodeURIComponent(classId)}&assignmentId=${encodeURIComponent(chosenTask.id)}`}>{chosenTask.title}</Link>} · {chosenCell.at ? w(`${stampLabel(chosenCell.at)} 제출, ${hoursLabel(chosenCell.hours)} 만에`, `handed in ${stampLabel(chosenCell.at)}, after ${hoursLabel(chosenCell.hours, true)}`) : w('아직 제출 기록이 없어요', 'no hand-in yet')}</> : w('칸을 누르면 낸 날짜와 시각이, 이름을 누르면 그 학생의 기록이 나와요.', 'Tap a cell for the date and time, or a name for that student.')}</p>
      {lastPage > 0 && <div className="hr-pager"><button type="button" aria-label={w('더 최근 숙제', 'Newer homework')} disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={18}/></button><span>{dayLabel(columns[columns.length - 1].task.createdAt)} ~ {dayLabel(columns[0].task.createdAt)} · {w(`${report.homework.length}개 중 ${columns.length}개`, `${columns.length} of ${report.homework.length}`)}</span><button type="button" aria-label={w('더 예전 숙제', 'Older homework')} disabled={page >= lastPage} onClick={() => setPage(page + 1)}><ChevronRight size={18}/></button></div>}
      <div className="hr-scroll" tabIndex={0} role="region" aria-labelledby="hr-matrix-title"><table className="hr-matrix">
        <thead><tr><th scope="col" className="hr-name">{w('학생', 'Student')}</th><th scope="col" className="hr-num">{w('냄', 'In')}</th><th scope="col" className="hr-num">{w('내기까지', 'Time')}</th>{columns.map(({task}) => <th scope="col" key={task.id} title={task.title}><time dateTime={task.createdAt}>{dayLabel(task.createdAt)}</time><span>{task.title}</span></th>)}</tr></thead>
        <tbody>{students.map(row => {
          const cells = new Map(row.cells.map(cell => [cell.task, cell]));
          return <tr key={row.id}><th scope="row" className="hr-name"><button type="button" onClick={() => onPupil(row.id)}><small>{row.number}</small>{row.name}</button></th><td className="hr-num">{row.counts.submitted}/{row.counts.total}</td><td className="hr-num">{hoursLabel(row.counts.medianHours, en)}</td>
            {columns.map(({task, index}) => {const cell = cells.get(index); return <td key={task.id}>{cell && <button type="button" className={`hr-cell ${tone(cell)}${picked?.pupil === row.id && picked.task === index ? ' is-picked' : ''}`} aria-label={`${row.name} · ${task.title} · ${cell.at ? stampLabel(cell.at) : w('제출 기록 없음', 'no hand-in')}`} onClick={() => setPicked({pupil: row.id, task: index})}>{glyph(cell)}</button>}</td>;})}</tr>;
        })}</tbody></table></div>
    </section>
    <div className="hr-charts">
      {report.trend.length > 1 && <section className="hr-panel"><TrendChart trend={report.trend} unit={report.unit} en={en}/></section>}
      {peak > 0 && <section className="hr-panel"><Columns title={w('하루 중 언제 내나요', 'When they hand in')} top={peak} everyLabel={3} hint={w(`${hourLabel(peakHour)}대에 가장 많이 내요`, `Busiest around ${hourLabel(peakHour, true)}`)} bars={report.hours.map((value, hour) => ({key: String(hour), label: w(`${hour}시`, String(hour)), value, detail: w(`${hourLabel(hour)}대: ${value}건`, `${hourLabel(hour, true)}: ${value}`)}))}/></section>}
    </div>
    <p className="hr-note">{w('숙제를 처음 낸 때를 기준으로 해요. 숨겨 둔 숙제도 함께 세고, 아무도 내지 않은 채 숨긴 숙제는 뺐어요', 'Times use the first hand-in. Hidden homework counts too, unless nobody handed it in')}{report.skipped ? w(` (${report.skipped}개).`, ` (${report.skipped}).`) : '.'}</p>
  </>;
}
