import assert from 'node:assert/strict';
import test from 'node:test';
import {
  confirmed, contentChanged, dayInput, dayLabel, eventSuggestions, familySees, homeworkSuggestions, idsInput, isShareToken, itemsInput, nextSchoolDay, noticeAccess, noticeAllowed, noticeText,
  publishInput, rangeInput, readState, seoulDay, shareActive, shareDays, smsHref, sortNotices, studentSees, timeLabel, timetableSuggestion,
} from './policy';

const NOW = Date.parse('2026-12-18T06:00:00Z'); // 금요일 오후 3시(서울)
const base = {publishAt: '2026-12-18T05:00:00.000Z', targetStudentIds: null as string[] | null, deletedAt: null as string | null, recheckFrom: null as string | null};

test('알림장: 날짜는 서울 기준이고 주말은 다음 수업일로 넘긴다', () => {
  assert.equal(seoulDay(Date.parse('2026-12-18T15:30:00Z')), '2026-12-19');
  assert.equal(nextSchoolDay('2026-12-18'), '2026-12-21');
  assert.equal(nextSchoolDay('2026-12-21'), '2026-12-22');
  assert.equal(dayLabel('2026-12-18'), '12월 18일 금요일');
  assert.equal(timeLabel('2026-12-18T05:30:00.000Z'), '12월 18일 오후 2시 30분');
  assert.equal(timeLabel('2026-12-18T15:00:00.000Z'), '12월 19일 오전 12시');
  for (const bad of ['2026-02-30', '2026-1-1', '', null]) assert.throws(() => dayInput(bad));
});
test('알림장: 항목은 빈 줄을 버리고 종류와 길이를 지킨다', () => {
  assert.deepEqual(itemsInput([{kind: 'supply', text: '  색연필 \n 12색 '}, {text: ' '}, {kind: '이상', text: '수학 익힘 35쪽'}]), [{kind: 'supply', text: '색연필 12색'}, {kind: 'note', text: '수학 익힘 35쪽'}]);
  assert.deepEqual(itemsInput([{kind: 'homework', text: '일기', assignmentId: 'a1'}, {kind: 'note', text: '가정통신문', assignmentId: 'a1'}]), [{kind: 'homework', text: '일기', assignmentId: 'a1'}, {kind: 'note', text: '가정통신문'}]);
  for (const bad of [[], [{text: ''}], 'x', [{text: 3}], [{text: 'ㄱ'.repeat(301)}], Array.from({length: 21}, () => ({text: '가'}))]) assert.throws(() => itemsInput(bad));
  assert.deepEqual(idsInput(['a', 'a', 'b'], '학생을', 5), ['a', 'b']);
  for (const bad of [['a/b'], 'a', ['a', 'b', 'c']]) assert.throws(() => idsInput(bad, '학생을', 2));
});
test('알림장: 예약은 60일 안, 지난 시각은 지금', () => {
  assert.equal(publishInput(undefined, NOW), new Date(NOW).toISOString());
  assert.equal(publishInput('2026-12-18T00:00:00Z', NOW), new Date(NOW).toISOString());
  assert.equal(publishInput('2026-12-19T08:00:00+09:00', NOW), '2026-12-18T23:00:00.000Z');
  assert.throws(() => publishInput('2027-03-01T00:00:00Z', NOW));
  assert.throws(() => publishInput('내일', NOW));
  assert.deepEqual(rangeInput(undefined, undefined, NOW), {from: '2026-12-04', to: '2026-12-25'});
  assert.throws(() => rangeInput('2026-01-01', '2026-12-01', NOW));
});
test('알림장: 예약 전·지운 것·남의 것은 보이지 않고, 일부 학생용은 학부모 링크에 나가지 않는다', () => {
  assert.ok(studentSees(base, 's1', NOW) && familySees(base, NOW));
  const later = {...base, publishAt: '2026-12-18T07:00:00.000Z'};
  assert.ok(!studentSees(later, 's1', NOW) && !familySees(later, NOW));
  const gone = {...base, deletedAt: '2026-12-18T05:30:00.000Z'};
  assert.ok(!studentSees(gone, 's1', NOW) && !familySees(gone, NOW));
  const one = {...base, targetStudentIds: ['s2']};
  assert.ok(studentSees(one, 's2', NOW) && !studentSees(one, 's1', NOW) && !familySees(one, NOW));
  assert.ok(!familySees({...base, targetStudentIds: []}, NOW));
});
test('알림장: 확인 집계와 다시 확인받기', () => {
  const students = [{id: 's1', number: 1, name: '가'}, {id: 's2', number: 2, name: '나'}, {id: 's3', number: 3, name: '다'}];
  const reads = new Map([['s1', '2026-12-18T05:10:00.000Z'], ['s2', '2026-12-18T05:50:00.000Z'], ['left', '2026-12-18T05:50:00.000Z']]);
  assert.deepEqual(readState(base, students, reads), {total: 3, read: 2, unread: ['s3']});
  assert.deepEqual(readState({...base, recheckFrom: '2026-12-18T05:30:00.000Z'}, students, reads), {total: 3, read: 1, unread: ['s1', 's3']});
  assert.deepEqual(readState({...base, targetStudentIds: ['s1', 'left']}, students, reads), {total: 1, read: 1, unread: []});
  assert.equal(confirmed(undefined, base), false);
});
test('알림장: 바뀐 것만 수정됨', () => {
  const row = {date: '2026-12-18', items: [{kind: 'note' as const, text: '가'}], files: [], targetStudentIds: ['b', 'a']};
  assert.equal(contentChanged(row, {...row, targetStudentIds: ['a', 'b']}), false);
  assert.equal(contentChanged(row, {...row, items: [{kind: 'supply', text: '가'}]}), true);
  assert.equal(contentChanged(row, {...row, targetStudentIds: null}), true);
  assert.deepEqual(sortNotices([{date: '2026-12-17', createdAt: 'b'}, {date: '2026-12-18', createdAt: 'a'}, {date: '2026-12-18', createdAt: 'c'}]).map(row => row.createdAt), ['c', 'a', 'b']);
});
test('알림장: 자동 채우기는 그날 낸 숙제와 곧 마감만, 숨긴 숙제·개인 일정은 빼고 고른다', () => {
  const tasks = [
    {id: 'new', title: '수학 익힘 35쪽', createdAt: '2026-12-18T01:00:00Z', dueAt: '2026-12-21T14:59:00Z', targetStudentIds: ['1', '2']},
    {id: 'part', title: '보충 학습', createdAt: '2026-12-18T02:00:00Z', dueAt: null, targetStudentIds: ['1']},
    {id: 'due', title: '독서록', createdAt: '2026-12-14T01:00:00Z', dueAt: '2026-12-21T14:59:00Z', targetStudentIds: ['1', '2']},
    {id: 'late', title: '지난 숙제', createdAt: '2026-12-10T01:00:00Z', dueAt: '2026-12-16T14:59:00Z', targetStudentIds: ['1', '2']},
    {id: 'hidden', title: '숨김', createdAt: '2026-12-18T01:00:00Z', dueAt: null, visibility: 'hidden', targetStudentIds: ['1', '2']},
    {id: 'future', title: '나중에 낸 숙제', createdAt: '2026-12-21T01:00:00Z', dueAt: '2026-12-21T14:59:00Z', targetStudentIds: ['1', '2']},
  ];
  const rows = homeworkSuggestions(tasks, '2026-12-18', 2);
  assert.deepEqual(rows.map(row => [row.key, row.part]), [['homework:new', false], ['homework:part', true], ['due:due', false]]);
  assert.equal(rows[0].item.text, '수학 익힘 35쪽 (12월 21일 월요일까지)');
  assert.equal(timetableSuggestion([{day: 1, period: 2, subject: '수학'}, {day: 1, period: 1, subject: '국어'}, {day: 5, period: 1, subject: '체육'}], '2026-12-18')[0].item.text, '12월 21일 월요일 시간표: 1 국어, 2 수학');
  assert.deepEqual(timetableSuggestion([], '2026-12-18'), []);
  assert.deepEqual(eventSuggestions([{id: 'a', title: '현장학습', kind: 'school'}, {id: 'b', title: '치과', kind: 'personal'}, {id: 'c', title: '부장 회의', kind: 'meeting'}], '2026-12-18').map(row => row.item.text), ['12월 21일 월요일 현장학습']);
});
test('알림장: 정해 두지 않으면 관리자에게만 열린다', () => {
  for (const value of [undefined, {}, {mode: '이상'}]) {
    assert.equal(noticeAllowed(noticeAccess(value), 't1', 'teacher'), false);
    assert.equal(noticeAllowed(noticeAccess(value), 'a1', 'admin'), true);
  }
  assert.equal(noticeAllowed(noticeAccess({mode: 'all'}), 't1', 'teacher'), true);
  assert.equal(noticeAllowed(noticeAccess({mode: 'allowlist', teacherUids: ['t1']}), 't2', 'teacher'), false);
  assert.equal(noticeAllowed(noticeAccess({mode: 'all'}), 's1', 'student'), false);
  assert.equal(noticeAllowed(noticeAccess({mode: 'off'}), 'a1', 'superadmin'), false);
  assert.equal(noticeAllowed(noticeAccess({mode: 'all'}), 'a1', 'admin', 'true'), false);
});
test('알림장: 학부모 링크 기간과 문자', () => {
  assert.equal(shareDays(undefined), 90);
  for (const bad of [0, 201, 1.5, '30']) assert.throws(() => shareDays(bad));
  assert.ok(shareActive({expiresAt: '2026-12-19T00:00:00Z'}, NOW));
  assert.ok(!shareActive({expiresAt: '2026-12-18T00:00:00Z'}, NOW) && !shareActive({expiresAt: '2026-12-19T00:00:00Z', revokedAt: 'x'}, NOW) && !shareActive({}, NOW) && !shareActive(undefined, NOW));
  assert.ok(isShareToken('a'.repeat(43)) && !isShareToken('a'.repeat(42)) && !isShareToken('../'.repeat(14) + 'a'));
  assert.equal(noticeText('2026-12-18', [{kind: 'note', text: '가정통신문'}, {kind: 'supply', text: '색연필'}]), '12월 18일 금요일 알림장\n1. 가정통신문\n2. [준비물] 색연필');
  assert.equal(smsHref('가 나', false), 'sms:?body=%EA%B0%80%20%EB%82%98');
  assert.ok(smsHref('가', true).startsWith('sms:&body='));
});
