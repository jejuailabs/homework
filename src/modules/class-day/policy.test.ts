import assert from 'node:assert/strict';
import {MAX_COLUMNS, applyPatch, attendanceCounts, changeColumns, columnsFor, dayPatchInput, emptyDay, exportRows, homeworkFor, homeworkState, isEmptyDay, markText, nextAttendance, type Attendance, type CheckColumn, type DayStudent} from './policy';

const roster = new Set(['a', 'b']), columns = new Set(['milk']);
const input = (value: unknown) => dayPatchInput(value, roster, columns);

// One tap at a time around the circle.
let kind: Attendance = 'present';
const seen = Array.from({length: 5}, () => kind = nextAttendance(kind));
assert.deepEqual(seen, ['absent', 'late', 'early', 'out', 'present']);

// Input: only this class's students and columns, known states, bounded text.
assert.deepEqual(input({attendance: {a: {status: 'late', reason: 'sick', note: ' 10시  등교 '}, b: {status: 'present'}}}), {attendance: {a: {status: 'late', reason: 'sick', note: '10시 등교'}, b: null}});
assert.throws(() => input({attendance: {stranger: {status: 'late'}}}), /명단에 없는/);
assert.throws(() => input({attendance: {a: {status: 'gone'}}}), /출결/);
assert.throws(() => input({attendance: {a: {status: 'late', reason: 'x'}}}), /사유/);
assert.throws(() => input({attendance: {a: {status: 'late', note: 'ㄱ'.repeat(41)}}}), /40자/);
assert.throws(() => input({checks: [{column: 'none', studentId: 'a', on: true}]}), /없어진/);
assert.throws(() => input({memo: {text: 'x'.repeat(3001), before: ''}}), /3000자/);
assert.throws(() => input({}), /바꿀 내용/);

// Two screens on the same day: each moves only what it names.
let day = applyPatch(emptyDay(), input({attendance: {a: {status: 'absent'}}, checks: [{column: 'milk', studentId: 'a', on: true}]}));
day = applyPatch(day, input({attendance: {b: {status: 'late'}}, checks: [{column: 'milk', studentId: 'b', on: true}]}));
assert.deepEqual([day.attendance.a.status, day.attendance.b.status, day.checks.milk], ['absent', 'late', ['a', 'b']]);
day = applyPatch(day, input({attendance: {a: null}, checks: [{column: 'milk', studentId: 'a', on: false}]}));
assert.deepEqual([Object.keys(day.attendance), day.checks.milk], [['b'], ['b']]);
// Text changed elsewhere is never overwritten silently; saving the same text twice is fine.
day = applyPatch(day, input({memo: {text: '체험학습 안내', before: ''}}));
assert.throws(() => applyPatch(day, input({memo: {text: '다른 글', before: ''}})), (error: {status?: number; current?: string}) => error.status === 409 && error.current === '체험학습 안내');
assert.equal(applyPatch(day, input({memo: {text: '체험학습 안내', before: ''}})).memo, '체험학습 안내');
assert.equal(isEmptyDay(applyPatch(day, {attendance: {b: null}, checks: [{column: 'milk', studentId: 'b', on: false}], memo: {text: '', before: '체험학습 안내'}})), true);

// Columns: hiding keeps the past, the same name brings it back.
let next = 0;
const change = (list: CheckColumn[], value: object) => changeColumns(list, value, () => `c${++next}`);
let list = change([], {action: 'add', name: ' 우유 '});
assert.deepEqual(list, [{id: 'c1', name: '우유'}]);
assert.throws(() => change(list, {action: 'add', name: '우유'}), /같은 이름/);
list = change(change(list, {action: 'add', name: '일기'}), {action: 'hide', id: 'c1'});
assert.deepEqual(columnsFor(list, emptyDay()).map(column => column.name), ['일기']);
assert.deepEqual(columnsFor(list, {...emptyDay(), checks: {c1: ['a']}}).map(column => column.name), ['우유', '일기']);
assert.equal(change(list, {action: 'add', name: '우유'}).find(column => column.name === '우유')!.id, 'c1');
assert.equal(change(list, {action: 'rename', id: 'c2', name: '독서'}).at(-1)!.name, '독서');
assert.throws(() => change(list, {action: 'rename', id: 'c1', name: '독서'}), /찾을 수 없/);
let full: CheckColumn[] = [];
for (let i = 0; i < MAX_COLUMNS; i++) full = change(full, {action: 'add', name: `칸${i}`});
assert.throws(() => change(full, {action: 'add', name: '하나 더'}), /8개까지/);

// Homework of the day: due that day, or handed out that day without a due date.
const task = (id: string, createdDay: string, dueDay: string | null, hidden = false) => ({id, title: id, createdDay, dueDay, hidden, targets: null});
assert.deepEqual(homeworkFor([task('new', '2026-12-24', null), task('due', '2026-12-20', '2026-12-24'), task('later', '2026-12-24', '2026-12-26'), task('old', '2026-12-20', null), task('hidden', '2026-12-20', '2026-12-24', true)], '2026-12-24').map(row => row.id), ['due', 'new']);
assert.deepEqual([homeworkState(undefined), homeworkState('pending'), homeworkState('done')], ['none', 'none', 'done']);

const students: DayStudent[] = [{id: 'a', number: 1, name: '김하나'}, {id: 'b', number: 2, name: '이두리'}];
const record = {attendance: {b: {status: 'absent' as const, reason: 'sick' as const, note: '독감'}, gone: {status: 'late' as const}}, checks: {c1: ['a']}, memo: '메모'};
assert.deepEqual(attendanceCounts(record, students), {present: 1, absent: 1, late: 0, early: 0, out: 0});
assert.equal(markText(record.attendance.b), '결석(질병) 독감');
assert.equal(markText(record.attendance.b, false), '결석');
const rows = (detail: boolean) => exportRows([{date: '2026-12-24', className: '3-2', record, columns: list, students: new Map(students.map(student => [student.id, student]))}], detail).slice(1);
assert.deepEqual(rows(true).find(row => row[3] === '이두리'), ['2026-12-24', '3-2', '2', '이두리', '결석', '질병', '독감', '', '']);
assert.equal(rows(true).at(-1)![8], '메모');
assert.equal(JSON.stringify(rows(false)).match(/질병|독감|메모/), null, 'reasons, notes and memos stay out without the sensitive choice');
console.log('class day policy tests passed');
