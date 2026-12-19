import assert from 'node:assert/strict';
import {buildHomeworkReport, hourLabel, homeworkPeriod, hoursLabel, median, presetPeriod, seoulDay, stampLabel, trendLabel, type HomeworkReportInput} from './homework-report';

const task = (id: string, createdAt: string, extra: Partial<HomeworkReportInput['assignments'][number]> = {}) => ({id, title: `숙제 ${id}`, createdAt, dueAt: null, archived: false, targetStudentIds: ['s1', 's2'], submittedCount: 1, ...extra});
const sent = (assignmentId: string, studentId: string, firstAt: string, status = 'done') => ({assignmentId, studentId, firstAt, status});
const base = (extra: Partial<HomeworkReportInput>): HomeworkReportInput => ({from: '2026-12-01', to: '2026-12-31', now: '2026-12-20T00:00:00.000Z', roster: [{id: 's2', number: 2, name: '나'}, {id: 's1', number: 1, name: '가'}], assignments: [], submissions: [], ...extra});

// Korea days, not UTC days: 15:00Z is already the next day in Seoul.
assert.equal(seoulDay('2026-11-30T15:00:00.000Z'), '2026-12-01');
assert.equal(seoulDay('nonsense'), '');
assert.equal(stampLabel('2026-12-15T11:31:00.000Z'), '12/15 20:31');
{
  const report = buildHomeworkReport(base({assignments: [task('before', '2026-11-30T14:59:59.000Z'), task('first', '2026-11-30T15:00:00.000Z'), task('last', '2026-12-31T14:59:59.000Z'), task('after', '2026-12-31T15:00:00.000Z')]}));
  assert.deepEqual(report.homework.map(row => row.id), ['first', 'last']);
  assert.deepEqual(report.students.map(row => row.id), ['s1', 's2'], 'by class number');
}
// Every state, with the deadline edge and the passed / future / absent deadline told apart.
{
  const due = '2026-12-02T00:00:00.000Z', open = '2026-12-01T00:00:00.000Z';
  const report = buildHomeworkReport(base({
    assignments: [task('a', open, {dueAt: due}), task('b', '2026-12-03T00:00:00.000Z', {dueAt: '2026-12-25T00:00:00.000Z'}), task('c', '2026-12-04T00:00:00.000Z'), task('d', '2026-12-05T00:00:00.000Z', {dueAt: '2026-12-06T00:00:00.000Z', targetStudentIds: ['s1']})],
    submissions: [sent('a', 's1', due), sent('a', 's2', '2026-12-02T00:00:00.001Z', 'submitted'), sent('c', 's2', '2026-12-04T06:30:00.000Z', 'revision')],
  }));
  const [one, two] = report.students;
  assert.deepEqual(one.cells.map(cell => cell.state), ['done', 'open', 'open', 'missing'], 'on the dot is on time; no deadline is never missing');
  assert.deepEqual(two.cells.map(cell => [cell.state, cell.review]), [['late', 'waiting'], ['open', null], ['done', 'revision']], 'not given homework has no cell');
  assert.equal(two.cells[2].hours, 6.5);
  assert.deepEqual({...report.counts, medianHours: null}, {total: 7, submitted: 3, late: 1, missing: 1, open: 3, waiting: 1, revision: 1, rate: 43, medianHours: null});
  assert.equal(report.counts.submitted + report.counts.missing + report.counts.open, report.counts.total, 'every cell is counted once');
  assert.equal(report.withDeadline, 3);
  assert.deepEqual([report.homework[0].targets, report.homework[0].submitted, report.homework[3].targets], [2, 2, 1]);
}
// Put-away homework keeps counting; put away before anyone handed it in, it was never really given.
{
  const report = buildHomeworkReport(base({assignments: [task('kept', '2026-12-01T00:00:00.000Z', {archived: true}), task('mistake', '2026-12-02T00:00:00.000Z', {archived: true, submittedCount: 0}), task('fresh', '2026-12-03T00:00:00.000Z', {submittedCount: 0})]}));
  assert.deepEqual(report.homework.map(row => row.id), ['kept', 'fresh']);
  assert.equal(report.skipped, 1);
}
// A pupil who left is not in the roster, so their hand-ins change nothing.
{
  const report = buildHomeworkReport(base({assignments: [task('a', '2026-12-01T00:00:00.000Z', {targetStudentIds: ['s1', 'gone']})], submissions: [sent('a', 'gone', '2026-12-01T01:00:00.000Z')]}));
  assert.deepEqual([report.counts.total, report.counts.submitted], [1, 0]);
}
assert.equal(median([]), null); assert.equal(median([5, 1, 3]), 3); assert.equal(median([1, 2, 100, 4]), 3);
// Nothing in the period: no division by zero anywhere.
{
  const report = buildHomeworkReport(base({}));
  assert.equal(report.counts.rate, null); assert.equal(report.counts.medianHours, null); assert.deepEqual(report.trend, []); assert.deepEqual(report.watch, []);
}
// Watch list: needs three settled homeworks, and today's homework never puts anyone on it.
{
  const days = (from: number, count: number) => Array.from({length: count}, (_, index) => task(`d${from + index}`, `2026-12-${String(from + index).padStart(2, '0')}T00:00:00.000Z`));
  const early = days(1, 4), late = days(10, 4), all = [...early, ...late];
  const drop = buildHomeworkReport(base({assignments: all, submissions: [...all.map(row => sent(row.id, 's1', row.createdAt)), ...early.map(row => sent(row.id, 's2', row.createdAt)), sent('d10', 's2', '2026-12-10T01:00:00.000Z')]}));
  assert.deepEqual(drop.watch, [{id: 's2', reason: 'drop', recentRate: 25, earlierRate: 100, recentSubmitted: 1, recentTotal: 4}]);
  const fresh = buildHomeworkReport(base({now: '2026-12-10T05:00:00.000Z', assignments: Array.from({length: 4}, (_, index) => task(`n${index}`, '2026-12-10T00:00:00.000Z'))}));
  assert.deepEqual(fresh.watch, [], 'given today');
}
// Weeks for a short stretch, months for a long one.
{
  const report = buildHomeworkReport(base({from: '2026-03-01', assignments: [task('a', '2026-09-01T00:00:00.000Z'), task('b', '2026-12-01T00:00:00.000Z')], submissions: [sent('a', 's1', '2026-09-01T01:00:00.000Z')]}));
  assert.deepEqual(report.trend, [{key: '2026-09', total: 2, submitted: 1, rate: 50}, {key: '2026-12', total: 2, submitted: 0, rate: 0}]);
  const weekly = buildHomeworkReport(base({assignments: [task('a', '2026-12-06T00:00:00.000Z'), task('b', '2026-12-07T00:00:00.000Z')]}));
  assert.deepEqual(weekly.trend.map(row => row.key), ['2026-11-30', '2026-12-07'], 'weeks start on Monday');
}
// Hours are Korean hours, and the usual hour needs three hand-ins.
{
  const tasks = ['a', 'b', 'c'].map((id, index) => task(id, `2026-12-0${index + 1}T00:00:00.000Z`));
  const report = buildHomeworkReport(base({assignments: tasks, submissions: [...tasks.map(row => sent(row.id, 's1', row.createdAt.replace('T00', 'T11'))), sent('a', 's2', '2026-12-01T11:00:00.000Z')]}));
  assert.equal(report.hours[20], 4); assert.equal(report.hours.reduce((sum, value) => sum + value, 0), 4);
  assert.deepEqual(report.students.map(row => row.usualHour), [20, null]);
}
assert.deepEqual(presetPeriod('week', '2026-12-20'), {from: '2026-12-14', to: '2026-12-20'});
assert.deepEqual(presetPeriod('month', '2026-12-20'), {from: '2026-12-01', to: '2026-12-20'});
assert.deepEqual(presetPeriod('lastMonth', '2026-01-05'), {from: '2025-12-01', to: '2025-12-31'});
assert.deepEqual(presetPeriod('term', '2026-12-20'), {from: '2026-08-01', to: '2026-12-20'});
assert.deepEqual(presetPeriod('term', '2027-02-10'), {from: '2026-08-01', to: '2027-02-10'});
assert.deepEqual(presetPeriod('term', '2027-07-31'), {from: '2027-03-01', to: '2027-07-31'});
assert.equal(homeworkPeriod('2026-02-30', '2026-03-01'), null); assert.equal(homeworkPeriod('2026-03-02', '2026-03-01'), null); assert.ok(homeworkPeriod('2026-03-01', '2026-03-01'));
assert.deepEqual([hoursLabel(null), hoursLabel(0), hoursLabel(0.5), hoursLabel(6.94), hoursLabel(53.3)], ['–', '1분', '30분', '6.9시간', '2.2일']);
assert.deepEqual([hourLabel(0), hourLabel(12), hourLabel(20)], ['오전 12시', '오후 12시', '오후 8시']);
assert.deepEqual([trendLabel('2026-12'), trendLabel('2026-12-07')], ['12월', '12/7~']);
console.log('homework report tests ok');
