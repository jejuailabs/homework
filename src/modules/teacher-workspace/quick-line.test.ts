import assert from 'node:assert/strict';
import {repeatText} from './repeat';
import {eventBody, parseQuickLine} from './quick-line';

// 2026-12-24 is a Thursday.
const TODAY = '2026-12-24';
/** as | date[~endDate] | time[~endTime] | words */
const read = (text: string, today = TODAY) => {
  const line = parseQuickLine(text, today)!;
  const span = (a: string | null, b: string | null) => !a ? '-' : b && b !== a ? `${a}~${b}` : a;
  return [line.as, span(line.date, line.endDate), span(line.time, line.endTime), line.as === 'todo' ? line.todoText : line.title].join(' | ');
};
const cases: [string, string][] = [
  ['내일 오후 3시 학년 협의', 'event | 2026-12-25 | 15:00 | 학년 협의'],
  ['다음 주 화 학부모 상담', 'event | 2026-12-29 | - | 학부모 상담'],
  ['다음주 화요일 10시~2시 연수', 'event | 2026-12-29 | 10:00~14:00 | 연수'],
  ['다음 주 화~목 현장학습', 'event | 2026-12-29~2026-12-31 | - | 현장학습'],
  ['금요일 회의', 'event | 2026-12-25 | - | 회의'],
  ['목요일 회의', 'event | 2026-12-24 | - | 회의'],
  ['이번 주 월요일 출장', 'event | 2026-12-21 | - | 출장'],
  ['월요일부터 수요일까지 재량휴업', 'event | 2026-12-28~2026-12-30 | - | 재량휴업'],
  ['11월 14~15일 수학여행', 'event | 2027-11-14~2027-11-15 | - | 수학여행'],
  ['12월 30일 ~ 1월 2일 연휴', 'event | 2026-12-30~2027-01-02 | - | 연휴'],
  ['12월 30일부터 겨울방학', 'event | 2026-12-30 | - | 겨울방학'],
  ['1월 5일 개학', 'event | 2027-01-05 | - | 개학'],
  ['12월 20일 출장', 'event | 2026-12-20 | - | 출장'],
  ['12/28(월) 14:30 교직원 회의', 'event | 2026-12-28 | 14:30 | 교직원 회의'],
  ['12/28~30 캠프', 'event | 2026-12-28~2026-12-30 | - | 캠프'],
  ['12/28 - 3시 회의', 'event | 2026-12-28 | 15:00 | 회의'],
  ['12.28.(월) 졸업식 예행', 'event | 2026-12-28 | - | 졸업식 예행'],
  ['2027-01-04 신년회', 'event | 2027-01-04 | - | 신년회'],
  ['2027년 1월 4일 신년회', 'event | 2027-01-04 | - | 신년회'],
  ['28일 오전 9시 반 병원', 'event | 2026-12-28 | 09:30 | 병원'],
  ['3일 부장 회의', 'event | 2027-01-03 | - | 부장 회의'],
  ['3일 뒤 상담', 'event | 2026-12-27 | - | 상담'],
  ['일주일 뒤 재검사', 'event | 2026-12-31 | - | 재검사'],
  ['다음 달 3일 안전교육', 'event | 2027-01-03 | - | 안전교육'],
  ['내일 9~11시 연구수업', 'event | 2026-12-25 | 09:00~11:00 | 연구수업'],
  ['내일 3시부터 4시 반까지 연수', 'event | 2026-12-25 | 15:00~16:30 | 연수'],
  ['내일 11시~1시 급식 지도', 'event | 2026-12-25 | 11:00~13:00 | 급식 지도'],
  ['내일 오후 2시 30분에 공개수업', 'event | 2026-12-25 | 14:30 | 공개수업'],
  ['학년 협의 내일 3시', 'event | 2026-12-25 | 15:00 | 학년 협의'],
  ['4시 회의', 'event | 2026-12-24 | 16:00 | 회의'],
  ['낮 12시 식사', 'event | 2026-12-24 | 12:00 | 식사'],
  ['내일 3시 회의 추가해 줘', 'event | 2026-12-25 | 15:00 | 회의'],
  ['12월 28일~29일 9시 연수', 'event | 2026-12-28~2026-12-29 | - | 9시 연수'],
  // Something to finish by then
  ['금요일까지 성적 입력', 'todo | 2026-12-25 | - | 성적 입력'],
  ['내일 3시까지 공문 제출', 'todo | 2026-12-25 | 15:00 | 3시까지 공문 제출'],
  // No date or time
  ['색종이 사기', 'todo | - | - | 색종이 사기'],
  // Words that only look like dates or times
  ['3교시 준비물 챙기기', 'todo | - | - | 3교시 준비물 챙기기'],
  ['연수 2시간 이수하기', 'todo | - | - | 연수 2시간 이수하기'],
  ['100일 잔치 준비', 'todo | - | - | 100일 잔치 준비'],
  ['3일간 관찰하기', 'todo | - | - | 3일간 관찰하기'],
  ['화단 물 주기', 'todo | - | - | 화단 물 주기'],
  ['평균 3.5 확인', 'todo | - | - | 평균 3.5 확인'],
  ['13월 40일 이상한 날', 'todo | - | - | 13월 40일 이상한 날'],
  ['오늘의 명언 고르기', 'todo | - | - | 오늘의 명언 고르기'],
];
const wrong = cases.filter(([text, expected]) => read(text) !== expected).map(([text, expected]) => `${text}\n   want ${expected}\n   got  ${read(text)}`);
assert.equal(wrong.length, 0, wrong.join('\n'));

assert.equal(parseQuickLine('   ', TODAY), null);
assert.equal(parseQuickLine('내일 3시', TODAY)!.title, '', 'a time with no words asks for a title');
assert.equal(parseQuickLine('내일 학년 협의', TODAY)!.kind, 'meeting');
assert.equal(parseQuickLine('금요일까지 성적 입력', TODAY)!.kind, 'deadline');
assert.equal(parseQuickLine('내일 운동회', TODAY)!.kind, 'school');
// 반복. TODAY is Thursday 2026-12-24.
const again = (text: string) => {const line = parseQuickLine(text, TODAY)!; return line.repeat ? `${repeatText(line.repeat, line.date!)} | ${line.date} | ${line.time ?? '-'}${line.endTime ? `~${line.endTime}` : ''} | ${line.title}` : line.unread ? 'unread' : 'once';};
const repeats: [string, string][] = [
  ['매주 화요일 3시 학년 협의', '매주 화 | 2026-12-29 | 15:00 | 학년 협의'],
  ['매주 화 수업 공개', '매주 화 | 2026-12-29 | - | 수업 공개'],
  ['매주 월수금 아침 독서', '매주 월·수·금 | 2026-12-25 | - | 아침 독서'],
  ['매주 월, 목요일 방과후 3시~4시', '매주 월·목 | 2026-12-24 | 15:00~16:00 | 방과후'],
  ['수요일마다 급식 지도', '매주 수 | 2026-12-30 | - | 급식 지도'],
  ['격주 금요일 동아리', '격주 금 | 2026-12-25 | - | 동아리'],
  ['3주마다 월요일 당번', '3주마다 월 | 2026-12-28 | - | 당번'],
  ['매달 25일 급여', '매달 25일 | 2026-12-25 | - | 급여'],
  ['매월 말일 출석부 마감', '매달 마지막 날 | 2026-12-31 | - | 출석부 마감'],
  ['매달 둘째 주 화요일 다모임', '매달 둘째 화요일 | 2027-01-12 | - | 다모임'],
  ['매달 마지막 금요일 4시 회의', '매달 마지막 금요일 | 2026-12-25 | 16:00 | 회의'],
  ['매년 5월 15일 스승의 날', '매년 5월 15일 | 2027-05-15 | - | 스승의 날'],
  ['매일 청소', '매일 | 2026-12-24 | - | 청소'],
  ['평일마다 8시 40분 아침맞이', '매주 월·화·수·목·금 | 2026-12-24 | 08:40 | 아침맞이'],
  ['매주 회의', '매주 목 | 2026-12-24 | - | 회의'],
  ['매주 화요일 회의 2월까지', '매주 화, 2027년 2월 28일까지 | 2026-12-29 | - | 회의'],
  ['1월 4일부터 매주 월요일 조회', '매주 월 | 2027-01-04 | - | 조회'],
  ['1월 4일~2월 5일 매주 금 상담', '매주 금, 2027년 2월 5일까지 | 2027-01-08 | - | 상담'],
  ['3일마다 물 주기', 'unread'],
  ['화요일 회의', 'once'],
];
const wrongAgain = repeats.filter(([text, expected]) => again(text) !== expected).map(([text, expected]) => `${text}\n   want ${expected}\n   got  ${again(text)}`);
assert.equal(wrongAgain.length, 0, wrongAgain.join('\n'));
assert.equal(parseQuickLine('매주 금요일까지 주간학습 올리기', TODAY)!.kind, 'deadline');
assert.equal(parseQuickLine('매주 금요일까지 주간학습 올리기', TODAY)!.as, 'event');
assert.equal(read('2월 29일 행사', '2028-02-01'), 'event | 2028-02-29 | - | 행사');

assert.deepEqual(eventBody({title: '회의', kind: 'meeting', date: TODAY, endDate: TODAY, time: '15:00', endTime: null}), {title: '회의', kind: 'meeting', allDay: false, start: '2026-12-24 15:00'});
assert.deepEqual(eventBody({title: '여행', kind: 'school', date: TODAY, endDate: '2026-12-25', time: null, endTime: null}), {title: '여행', kind: 'school', allDay: true, start: TODAY, end: '2026-12-25'});
console.log(`한 줄 적기 읽기 ${cases.length}문장 통과`);
