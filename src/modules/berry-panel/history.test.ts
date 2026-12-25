import assert from 'node:assert/strict';
import test from 'node:test';
import {berryDay, dayLabel, pastConversations, pastTurns, todayConversation} from './history';

const at = (kst: string) => Date.parse(`${kst}+09:00`);
test('a Berry day runs from 01:00 to 01:00 in Seoul', () => {
  assert.equal(berryDay(at('2026-12-25T00:59:00')), '2026-12-24');
  assert.equal(berryDay(at('2026-12-25T01:00:00')), '2026-12-25');
  const rows = [
    {id: 'routine', surface: 'routine', last_message_at: new Date(at('2026-12-25T08:00:00')).toISOString()},
    {id: 'phone', surface: 'app', last_message_at: new Date(at('2026-12-24T23:50:00')).toISOString()},
    {id: 'old', surface: 'web', last_message_at: new Date(at('2026-12-23T10:00:00')).toISOString()},
  ];
  assert.equal(todayConversation(rows, at('2026-12-25T00:30:00')), 'phone', 'the same talk goes on until 01:00, on any device');
  assert.equal(todayConversation(rows, at('2026-12-25T01:00:00')), null, 'after 01:00 a new one starts, and a routine is not a talk');
  assert.equal(todayConversation(undefined, 0), null);
});
test('stored messages come back as they looked: file markers become files, unknown rows are dropped', () => {
  assert.deepEqual(pastTurns([
    {role: 'user', text: '이거 봐 줘\n[첨부: 가정 통신문.hwp · ab-1] [첨부: b.pdf · c2]'}, {role: 'assistant', text: '네'}, {role: 'tool', text: 'x'}, null,
  ]), [{role: 'user', text: '이거 봐 줘', files: [{id: 'ab-1', name: '가정 통신문.hwp'}, {id: 'c2', name: 'b.pdf'}]}, {role: 'assistant', text: '네'}]);
});
test('the past list leaves routines out and names days plainly', () => {
  assert.deepEqual(pastConversations([{conversation_id: 'a', day: '2026-12-24', title: '숙제 확인 [첨부: 긴 이름', turns: 3, routine: false}, {conversation_id: 'b', day: '2026-12-24', title: '아침', turns: 1, routine: true}]),
    [{id: 'a', day: '2026-12-24', title: '숙제 확인', turns: 3}]);
  const now = at('2026-12-25T09:00:00');
  assert.deepEqual(['2026-12-25', '2026-12-24', '2026-12-23', '2025-12-31'].map(day => dayLabel(day, now)), ['오늘', '어제', '12월 23일 (수)', '2025년 12월 31일 (수)']);
});
