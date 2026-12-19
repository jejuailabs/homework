import {dayLabel, hourLabel, hoursLabel, stampLabel, trendLabel, type HomeworkCell, type HomeworkReport, type HomeworkTrend, type ReportHomework, type ReportPupil} from './homework-report';

/** A4 printouts ("PDF로 저장" in the print window) and the CSV. Every text goes through `esc`: titles and names are typed by people. */
type Value = string | number;
const esc = (value: Value) => String(value).replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]!));
const rateText = (rate: number | null) => rate === null ? '–' : `${rate}%`;
export function cellLabel(cell: Pick<HomeworkCell, 'state' | 'review'>, en = false) {
  if (cell.review === 'revision') return en ? 'Try again' : '다시 하기';
  return en ? {done: 'Handed in', late: 'Late', missing: 'Missed', open: 'Not yet'}[cell.state] : {done: '냄', late: '늦게 냄', missing: '안 냄', open: '아직'}[cell.state];
}
const table = (headers: string[], rows: Value[][], empty: string) => `<table><thead><tr>${headers.map(header => `<th>${esc(header)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(row => `<tr>${row.map(value => `<td>${esc(value)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}">${esc(empty)}</td></tr>`}</tbody></table>`;
const tiles = (items: [string, Value, string][]) => `<div class="tiles">${items.map(([label, value, note]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`).join('')}</div>`;
const bars = (items: {label: string; value: number; text: string}[], top: number) => `<div class="bars">${items.map(item => `<div><em>${esc(item.text)}</em><i style="height:${Math.round(item.value / Math.max(top, 1) * 60)}px"></i><span>${esc(item.label)}</span></div>`).join('')}</div>`;
const trendBars = (trend: HomeworkTrend[], en: boolean) => bars(trend.slice(-12).map(row => ({label: trendLabel(row.key, en), value: row.rate, text: `${row.rate}%`})), 100);
const note = (en: boolean) => en
  ? 'Time taken runs from opening the homework to the first hand-in, so it includes school and sleep; it is not working time. The typical value is the median. Homework without a deadline is never counted as late or missed. Korea Standard Time.'
  : '걸린 시간은 숙제가 나온 때부터 처음 낸 때까지예요. 학교에 있던 시간과 잠잔 시간도 들어가므로 숙제를 한 시간과는 달라요. 보통 값은 중앙값이에요. 마감일이 없는 숙제는 늦음이나 안 냄으로 세지 않아요. 한국 시간 기준.';

const CSS = `@page{size:A4;margin:14mm}*{box-sizing:border-box}
body{font:12px/1.55 "Malgun Gothic","Apple SD Gothic Neo",Arial,sans-serif;color:#243e36;margin:0;background:#fff}
main{max-width:820px;margin:auto;padding:28px}
header{border-bottom:3px solid #397960;padding-bottom:12px}
h1{font-size:23px;line-height:1.3;margin:0 0 4px;overflow-wrap:anywhere}h2{font-size:15px;margin:20px 0 8px;break-after:avoid}p{margin:0}.sub{color:#5d7168}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}.tiles>div{border:1px solid #d5e0dc;border-radius:8px;padding:10px 12px}
.tiles span,.tiles small{display:block;font-size:11px;color:#5d7168}.tiles strong{display:block;font-size:21px;line-height:1.4}
.bars{display:flex;align-items:flex-end;gap:4px;min-height:80px;margin-bottom:26px;border-bottom:1px solid #b9c9c2}
.bars>div{flex:1;max-width:60px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;position:relative;min-width:0}
.bars i{display:block;width:100%;max-width:26px;background:#397960;border-radius:3px 3px 0 0}.bars em{font-style:normal;font-size:9px;color:#5d7168}
.bars span{position:absolute;bottom:-18px;font-size:9px;color:#5d7168;white-space:nowrap}
table{border-collapse:collapse;width:100%;font-size:11px}th,td{border-bottom:1px solid #d5e0dc;text-align:left;padding:5px 6px;overflow-wrap:anywhere}
th{background:#f0f5f2;white-space:nowrap}tr,.tiles,.bars{break-inside:avoid}thead{display:table-header-group}
footer{border-top:1px solid #d5e0dc;margin-top:18px;padding-top:8px;color:#5d7168;font-size:10px}
.print-action{display:block;margin:18px auto 0;border:0;border-radius:8px;background:#397960;color:#fff;padding:12px 20px;font:inherit;cursor:pointer}
@media print{main{padding:0;max-width:none}.print-action{display:none}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@media(max-width:600px){main{padding:16px}.tiles{grid-template-columns:1fr 1fr}}`;
function page(heading: string, sub: string, body: string, en: boolean) {
  return `<!doctype html><html lang="${en ? 'en' : 'ko'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title><style>${CSS}</style></head><body><main><header><h1>${esc(heading)}</h1><p class="sub">${esc(sub)}</p></header>${body}<footer>${esc(note(en))}</footer></main></body></html>`;
}
/** "전체" asks from 2020; on paper the first homework is the honest start. */
const periodText = (report: HomeworkReport) => `${report.from <= '2020-01-01' && report.homework.length ? dayOf(report.homework[0].createdAt) : report.from} ~ ${report.to}`;
const dayOf = (iso: string) => stampFull(iso).slice(0, 10);
const stampFull = (value: string | null) => value ? new Date(Date.parse(value) + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '';

export function classHomeworkHtml(report: HomeworkReport, className: string, en = false) {
  const w = (ko: string, english: string) => en ? english : ko, {counts} = report, none = w('이 기간에 낸 숙제가 없어요.', 'No homework in this period.');
  const peak = Math.max(...report.hours);
  const body = tiles([
    [w('완료율', 'Handed in'), rateText(counts.rate), `${counts.submitted}/${counts.total}`],
    [w('안 낸 숙제', 'Not handed in'), counts.missing + counts.open, w(`마감 지남 ${counts.missing}`, `${counts.missing} past the deadline`)],
    [w('내기까지 보통', 'Typical time'), hoursLabel(counts.medianHours, en), w('중앙값', 'median')],
    [w('숙제', 'Homework'), report.homework.length, w(`마감 있는 숙제 ${report.withDeadline}`, `${report.withDeadline} with a deadline`)],
  ]) + (report.trend.length > 1 ? `<h2>${w('완료율 흐름', 'Hand-in rate')}</h2>${trendBars(report.trend, en)}` : '')
    + (peak ? `<h2>${w('하루 중 언제 내나요 (시)', 'When they hand in (hour)')}</h2>${bars(report.hours.map((value, hour) => ({label: String(hour), value, text: value === peak ? String(value) : ''})), peak)}` : '')
    + `<h2>${w('학생별', 'Students')}</h2>${table([w('번호', 'No.'), w('이름', 'Name'), w('받은 숙제', 'Given'), w('냄', 'Handed in'), w('늦게 냄', 'Late'), w('안 냄', 'Missed'), w('아직', 'Not yet'), w('완료율', 'Rate'), w('내기까지', 'Time'), w('주로 내는 때', 'Usual time')], report.students.map(row => [row.number, row.name, row.counts.total, row.counts.submitted, row.counts.late, row.counts.missing, row.counts.open, rateText(row.counts.rate), hoursLabel(row.counts.medianHours, en), row.usualHour === null ? '–' : hourLabel(row.usualHour, en)]), none)}`
    + `<h2>${w('숙제별', 'Homework')}</h2>${table([w('나온 날', 'Given'), w('숙제', 'Title'), w('마감', 'Due'), w('냄', 'Handed in'), w('내기까지', 'Time')], report.homework.map(row => [dayLabel(row.createdAt), row.title, stampLabel(row.dueAt), `${row.submitted}/${row.targets}`, hoursLabel(row.medianHours, en)]), none)}`;
  return page(w(`${className} 숙제 리포트`, `${className} homework report`).trim(), `${periodText(report)} · ${w('만든 때', 'Made')} ${stampLabel(report.generatedAt)}`, body, en);
}

/** One pupil, for a parent meeting: their own record only — no classmate, class average or rank. */
export function pupilHomeworkHtml(pupil: ReportPupil, report: HomeworkReport, className: string, en = false) {
  const w = (ko: string, english: string) => en ? english : ko, {counts} = pupil, task = (cell: HomeworkCell): ReportHomework => report.homework[cell.task];
  const body = tiles([
    [w('낸 숙제', 'Handed in'), `${counts.submitted}/${counts.total}`, rateText(counts.rate)],
    [w('안 낸 숙제', 'Not handed in'), counts.missing + counts.open, w(`마감 지남 ${counts.missing}`, `${counts.missing} past the deadline`)],
    [w('내기까지 보통', 'Typical time'), hoursLabel(counts.medianHours, en), w('중앙값', 'median')],
    [w('주로 내는 때', 'Usual time'), pupil.usualHour === null ? '–' : hourLabel(pupil.usualHour, en), w(`늦게 냄 ${counts.late}`, `${counts.late} late`)],
  ]) + (pupil.trend.length > 1 ? `<h2>${w('완료율 흐름', 'Hand-in rate')}</h2>${trendBars(pupil.trend, en)}` : '')
    + `<h2>${w('숙제 기록', 'Homework record')}</h2>${table([w('나온 날', 'Given'), w('숙제', 'Title'), w('제출한 때', 'Handed in'), w('걸린 시간', 'Time'), w('상태', 'Status')], [...pupil.cells].reverse().map(cell => [dayLabel(task(cell).createdAt), task(cell).title, stampLabel(cell.at), hoursLabel(cell.hours, en), cellLabel(cell, en)]), w('이 기간에 받은 숙제가 없어요.', 'No homework in this period.'))}`;
  return page(w(`${pupil.name} 숙제 기록`, `${pupil.name}: homework record`), [className, w(`${pupil.number}번`, `No. ${pupil.number}`), periodText(report)].filter(Boolean).join(' · '), body, en);
}

const csvCell = (value: Value) => {
  const text = String(value);
  // Quoting alone does not stop a spreadsheet from running a title that starts like a formula.
  return `"${(/^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};
/** One line per pupil and homework, so a teacher can filter and pivot it. */
export function homeworkCsv(report: HomeworkReport, en = false) {
  const w = (ko: string, english: string) => en ? english : ko;
  const rows: Value[][] = [[w('번호', 'No.'), w('이름', 'Name'), w('숙제', 'Homework'), w('나온 때', 'Given'), w('마감', 'Due'), w('상태', 'Status'), w('제출한 때', 'Handed in'), w('걸린 시간(시간)', 'Hours taken')]];
  for (const pupil of report.students) for (const cell of pupil.cells) {
    const task = report.homework[cell.task];
    rows.push([pupil.number, pupil.name, task.title, stampFull(task.createdAt), stampFull(task.dueAt), cellLabel(cell, en), stampFull(cell.at), cell.hours ?? '']);
  }
  return '\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}

/** Opens the printout in its own window. False when the browser blocked the pop-up. */
export function openPrintout(html: string, en = false) {
  const popup = window.open('', '_blank', 'width=960,height=760');
  if (!popup) return false;
  popup.opener = null;
  popup.document.write(html); popup.document.close();
  const button = popup.document.createElement('button');
  button.className = 'print-action'; button.textContent = en ? 'Print / Save as PDF' : '인쇄 / PDF로 저장';
  button.addEventListener('click', () => popup.print()); popup.document.body.prepend(button);
  popup.setTimeout(() => {if (!popup.closed) {popup.focus(); popup.print();}}, 200);
  return true;
}
