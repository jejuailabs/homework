import assert from 'node:assert/strict';
import {moveRule, nextOccurrence, occurrenceId, occurrences, repeatInput, repeatText, ruleFromIcs, shiftTimes, splitOccurrence} from './repeat';

const list = (rule: object, start: string, to: string, skip: string[] = []) => occurrences({repeat: repeatInput(rule, start)!, startDate: start, skip}, start, to).join(' ');
assert.equal(list({unit: 'week'}, '2026-12-22', '2027-01-12'), '2026-12-22 2026-12-29 2027-01-05 2027-01-12');
assert.equal(list({unit: 'week', every: 2, days: [1, 5]}, '2026-12-04', '2027-01-04'), '2026-12-04 2026-12-14 2026-12-18 2026-12-28 2027-01-01', '격주는 월요일에 시작하는 주로 센다');
assert.equal(list({unit: 'week', until: '2027-01-04'}, '2026-12-22', '2027-02-01', ['2026-12-29']), '2026-12-22');
assert.equal(list({unit: 'month', day: 31}, '2027-01-31', '2027-04-30'), '2027-01-31 2027-02-28 2027-03-31 2027-04-30');
assert.equal(list({unit: 'month', nth: 2, weekday: 2}, '2026-12-08', '2027-02-28'), '2026-12-08 2027-01-12 2027-02-09');
assert.equal(list({unit: 'month', nth: -1, weekday: 5}, '2026-12-25', '2027-02-28'), '2026-12-25 2027-01-29 2027-02-26');
assert.equal(list({unit: 'year'}, '2026-05-15', '2028-12-31'), '2026-05-15 2027-05-15 2028-05-15');
assert.equal(nextOccurrence({repeat: repeatInput({unit: 'year', day: 29}, '2028-02-29')!, startDate: '2028-02-29'}, '2028-03-01'), '2029-02-28');
assert.equal(nextOccurrence({repeat: repeatInput({unit: 'week', until: '2026-12-29'}, '2026-12-22')!, startDate: '2026-12-22'}, '2026-12-30'), null);

for (const bad of [{unit: 'day'}, {unit: 'week', days: []}, {unit: 'week', days: [7]}, {unit: 'week', every: 0}, {unit: 'month', day: 32}, {unit: 'month', nth: 5}, {unit: 'week', until: '2026-12-01'}, 'week', [1]]) assert.throws(() => repeatInput(bad, '2026-12-22'));
assert.equal(repeatInput(null, '2026-12-22'), null);

const text = (rule: object, start = '2026-12-22') => repeatText(repeatInput(rule, start)!, start);
assert.deepEqual([text({unit: 'week', days: [0, 4, 2]}), text({unit: 'week', every: 2}), text({unit: 'month'}), text({unit: 'month', nth: 4}), text({unit: 'year'}), text({unit: 'month', day: 31, until: '2027-02-28'})],
  ['매주 화·목·일', '격주 화', '매달 22일', '매달 넷째 화요일', '매년 12월 22일', '매달 마지막 날, 2027년 2월 28일까지']);
// Moved with its event.
const moved = (rule: object, from: string, to: string) => repeatText(moveRule(repeatInput(rule, from)!, from, to), to);
assert.deepEqual([moved({unit: 'week'}, '2026-12-22', '2026-12-23'), moved({unit: 'month'}, '2026-12-22', '2026-12-23'), moved({unit: 'month', nth: -1}, '2026-12-29', '2026-12-30'), moved({unit: 'week', days: [0]}, '2026-12-27', '2026-12-26')],
  ['매주 수', '매달 23일', '매달 마지막 수요일', '매주 토']);

assert.deepEqual(splitOccurrence(occurrenceId('Ab_1-x', '2026-12-22')), {id: 'Ab_1-x', date: '2026-12-22'});
assert.deepEqual(splitOccurrence('Ab_1-x'), {id: 'Ab_1-x', date: null});
assert.deepEqual(shiftTimes({start: '2026-12-22T06:00:00.000Z', end: '2026-12-22T07:00:00.000Z'}, 14), {start: '2027-01-05T06:00:00.000Z', end: '2027-01-05T07:00:00.000Z'});

// ICS rules. 2026-12-01 is a Tuesday.
const ics = (rule: string, start = '2026-12-01') => {const read = ruleFromIcs(rule, start, start.length === 10); return read && repeatText(read, '2026-12-01');};
assert.deepEqual([ics('FREQ=WEEKLY;BYDAY=TU,TH;WKST=SU'), ics('FREQ=DAILY;COUNT=3'), ics('FREQ=MONTHLY;BYDAY=1TU'), ics('FREQ=MONTHLY;BYDAY=TU;BYSETPOS=1'), ics('FREQ=YEARLY'), ics('FREQ=WEEKLY;UNTIL=20261215')],
  ['매주 화·목', '매일, 2026년 12월 3일까지', '매달 첫째 화요일', '매달 첫째 화요일', '매년 12월 1일', '매주 화, 2026년 12월 15일까지']);
const at = '2026-12-01T06:00:00.000Z';
assert.equal(ics('FREQ=WEEKLY;UNTIL=20261215T060000Z', at), '매주 화, 2026년 12월 15일까지');
assert.equal(ics('FREQ=WEEKLY;UNTIL=20261215T055959Z', at), '매주 화, 2026년 12월 14일까지', 'the end is an instant, not a day');
for (const unread of ['FREQ=HOURLY', 'FREQ=DAILY;INTERVAL=3', 'FREQ=MONTHLY;BYDAY=5TU', 'FREQ=MONTHLY;BYDAY=TU', 'FREQ=WEEKLY;BYDAY=WE', 'FREQ=YEARLY;BYWEEKNO=3', '']) assert.equal(ics(unread), null, unread);
assert.equal(ruleFromIcs('FREQ=MONTHLY', '2026-12-31', true), null, 'other calendars skip short months');
console.log('repeat tests passed');
