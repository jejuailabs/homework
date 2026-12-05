import assert from 'node:assert/strict';
import {CORE_IDS, ELSEWHERE, FEATURES, LIVE, SECTIONS, STEPS, TABS, searchFeatures, sectionName} from './features';
import {applyOverrides, causes, expand, hourStats, progressToDate, schoolWeekOf, setSlot, suggestAdjust, week, weekStartOf, weekdayOf} from './engine';
import {AUTONOMY_MIN, nationalChecks} from './rules';
import {BERRY_TASKS, featureTask} from './berry-tasks';
import {SAMPLE_PLAN} from './sample';
import {buildXlsx, sheetName} from './xlsx';
import {FILE_KINDS, buildFile} from './files';
import {PlanError, curriculumAccess, curriculumAllowed, planInput} from './policy';
import {HOLIDAYS_2026, starterPlan, subjectsFor, templateFromSlots} from './starter';
import {changeSummary} from './changes';
import {holidayDays, mergeSchoolDays, needsRefresh, neisDays, schoolDays, schoolInput} from './school';

// 스쿨마스터 기능 229개가 빠짐없이, 한 번씩, 메뉴 자리를 갖는다.
assert.equal(FEATURES.length, 229, '설계도 제1부의 기능 수');
assert.equal(new Set(FEATURES.map(feature => feature.id)).size, 229, 'ID가 겹치지 않는다');
for (const section of SECTIONS) assert.ok(FEATURES.some(feature => feature.section === section.key), `${section.key} ${section.name}: 메뉴에 기능이 하나 이상`);
for (const tab of TABS) {
  assert.ok(STEPS.some(step => step.tab === tab.key), `${tab.name}: 흐름 단계가 있다`);
  assert.ok(FEATURES.filter(feature => feature.tab === tab.key && feature.core).length >= 3, `${tab.name}: 핵심 기능이 3개 이상 먼저 보인다`);
}
for (const id of [...CORE_IDS, ...Object.keys(LIVE), ...Object.keys(ELSEWHERE)]) assert.ok(FEATURES.some(feature => feature.id === id), `${id}: 표에 있는 기능만 표시한다`);
assert.deepEqual([...new Set(FEATURES.map(feature => feature.phase))].sort(), [1, 2, 3, 4], '1~4단계에 모두 나뉜다');
assert.ok(FEATURES.filter(feature => feature.status === 'elsewhere').every(feature => feature.link?.startsWith('/teacher/')), '다른 메뉴로 보내는 기능은 실제 주소를 갖는다');
assert.ok(FEATURES.filter(feature => feature.status !== 'live').every(feature => feature.berry === null), '아직 안 되는 기능을 베리가 된다고 말하지 않는다');
assert.ok(searchFeatures('시수').some(feature => feature.section === '1.2.4'), '"시수"로 연간시간표를 찾는다');
assert.ok(searchFeatures('나이스 올리기').some(feature => feature.id === '2.5-05'), '"나이스 올리기"로 평어 올리기를 찾는다');
assert.equal(searchFeatures('   ').length, 0);
assert.ok(searchFeatures('타이머')[0].link === '/teacher/tools/timer', '타이머는 이미 있는 도구로 보낸다');

// 계산기: 차시 한 칸이 원자다.
const sessions = expand(SAMPLE_PLAN);
assert.equal(new Set(sessions.map(session => `${session.date}:${session.period}`)).size, sessions.length, '같은 날 같은 교시에 수업이 둘일 수 없다');
assert.ok(sessions.every(session => weekdayOf(session.date) <= 5), '주말 수업 없음');
assert.ok(!sessions.some(session => session.date === '2026-05-05'), '공휴일은 수업 없음');
assert.equal(sessions.filter(session => session.date === '2026-03-03').length, 4, '행사로 4교시까지만 하는 날');
const stats = hourStats(SAMPLE_PLAN, sessions);
assert.ok(stats.schoolDays.year >= SAMPLE_PLAN.daysRequired, `예시 학교는 수업일수 기준을 채운다 (${stats.schoolDays.year}일)`);
assert.equal(stats.total.planned.year, sessions.length, '합계 = 차시 수');
assert.equal(stats.total.planned.year, stats.rows.reduce((sum, row) => sum + row.planned.year, 0));
assert.ok(stats.rows.some(row => row.diff.year < 0) && stats.rows.some(row => row.diff.year > 0), '예시에는 부족(빨강)과 초과(파랑)가 둘 다 보인다');
assert.ok(stats.warnings.some(text => text.includes('모자라요')), '부족한 교과를 문장으로 알려 준다');

// 기초시간표 한 칸을 바꾸면 시수·주간학습이 함께 바뀐다(따로 저장하지 않으므로 어긋날 수 없다).
const changed = setSlot(SAMPLE_PLAN, 1, 3, 5, 'mat'), after = hourStats(changed);
const pick = (value: typeof stats, key: string) => value.rows.find(row => row.subject === key)!.planned[1];
assert.ok(pick(after, 'mat') > pick(stats, 'mat') && pick(after, 'eth') < pick(stats, 'eth'), '수 5교시 도덕 → 수학: 수학 늘고 도덕 줄어든다');
assert.equal(after.total.planned[1], stats.total.planned[1], '칸을 바꿔도 전체 시수는 같다');
assert.equal(SAMPLE_PLAN.templates[1].find(slot => slot.weekday === 3 && slot.period === 5)?.subject, 'eth', '원본 계획은 그대로');
assert.equal(hourStats(setSlot(SAMPLE_PLAN, 1, 3, 5, null)).total.planned[1], stats.total.planned[1] - pick(stats, 'eth') + pick(hourStats(setSlot(SAMPLE_PLAN, 1, 3, 5, null)), 'eth'), '칸을 비우면 그만큼 준다');

const days = week(SAMPLE_PLAN, '2026-05-06', sessions);
assert.equal(days.length, 5);
assert.equal(days[0].date, '2026-05-04');
assert.equal(days[0].school, false, '재량휴업일');
assert.equal(days[1].note?.name, '어린이날');
assert.ok(days[2].cells.length > 0 && days[2].cells.every(cell => cell.unit), '수업일 칸에는 단원이 붙는다');
assert.equal(weekStartOf('2026-03-08'), '2026-03-02', '일요일은 그 주 월요일로');
assert.equal(schoolWeekOf('2026-11-22'), '2026-11-23', '일요일의 "이번 주 주간학습"은 다음 주');
assert.equal(schoolWeekOf('2026-11-20'), '2026-11-20', '평일은 그대로');
const progress = progressToDate(SAMPLE_PLAN, '2026-04-01', sessions);
assert.ok(progress.every(entry => entry.done <= entry.total && entry.next), '진도율과 다음 차시');

// 엑셀: 압축 파일 머리, 시트 이름 규칙, 세 종류 모두 생성.
const bytes = buildXlsx([{name: '시험', rows: [['<&>', 1, {value: -2, style: 'short'}]]}]);
assert.equal(String.fromCharCode(bytes[0], bytes[1]), 'PK');
const text = new TextDecoder().decode(bytes);
assert.ok(text.includes('&lt;&amp;&gt;') && text.includes('<v>-2</v>'), '특수 문자는 바꾸고 숫자는 숫자로');
assert.equal(sheetName('1/2학기:[진도]'), '1 2학기  진도 ');
for (const kind of FILE_KINDS) {
  const file = buildFile(SAMPLE_PLAN, kind, '2026-05-06');
  assert.ok(file.bytes.length > 500 && file.name.endsWith('_예시.xlsx'), `${kind} 파일과 이름`);
}
assert.ok(new TextDecoder().decode(buildFile(SAMPLE_PLAN, 'hours').bytes).includes('시험용 예시 학급'), '예시 자료라고 파일 안에도 적는다');
assert.deepEqual(buildFile(SAMPLE_PLAN, 'hours').bytes, buildFile(SAMPLE_PLAN, 'hours').bytes, '같은 입력이면 같은 파일');

// 숨김 시험: 기본은 꺼짐, 관리자만 확인용으로 열림, 비상 스위치는 관리자까지 끈다.
const off = curriculumAccess(undefined);
assert.equal(off.mode, 'off');
assert.equal(curriculumAllowed(off, 'teacher1', 'teacher'), false, '기본값에서 일반 선생님에게 안 보인다');
assert.equal(curriculumAllowed(off, 'admin1', 'superadmin'), true, '관리자는 확인용으로 열 수 있다');
assert.equal(curriculumAllowed(off, 'admin1', 'superadmin', 'true'), false, 'CURRICULUM_DISABLED=true는 모두 끈다');
const pilot = curriculumAccess({mode: 'allowlist', teacherUids: ['teacher1', 'bad id!', 3]});
assert.deepEqual(pilot.teacherUids, ['teacher1'], '이상한 값은 버린다');
assert.equal(curriculumAllowed(pilot, 'teacher1', 'teacher'), true);
assert.equal(curriculumAllowed(pilot, 'teacher2', 'teacher'), false);
assert.equal(curriculumAllowed(curriculumAccess({mode: 'all'}), 'student1', 'student'), false, '학생에게는 열리지 않는다');
assert.equal(curriculumAccess({mode: 'everyone'}).mode, 'off', '모르는 값은 꺼짐');

// 우리 반 시작: 확실한 것만 채우고, 비운 곳은 시수표가 알린다.
assert.deepEqual(subjectsFor(1).map(entry => entry.name), ['국어', '수학', '바른 생활', '슬기로운 생활', '즐거운 생활', '창의적 체험활동'], '1·2학년은 통합교과');
assert.ok(subjectsFor(5).some(entry => entry.name === '실과') && !subjectsFor(4).some(entry => entry.name === '실과'), '실과는 5·6학년만');
const mine = starterPlan({schoolName: '제주시험초', className: '3학년 2반', grade: 3, useSampleTimetable: false});
assert.equal(mine.sample, false);
assert.equal(mine.templates[1].length, 0, '시간표는 비운 채 시작');
assert.ok(mine.subjects.every(entry => entry.standard[1] === 0 && entry.standard[2] === 0), '기준시수는 학교마다 달라 비운다');
assert.ok(HOLIDAYS_2026.some(day => day.date === '2026-05-01') && HOLIDAYS_2026.some(day => day.date === '2026-07-17'), '2026년부터 노동절·제헌절 공휴일');
const fresh = hourStats(mine);
assert.ok(fresh.rows.every(row => !row.hasStandard) && !fresh.total.hasStandard, '기준 없는 교과는 증감을 비교하지 않는다');
assert.ok(fresh.warnings.some(text => text.includes('기준시수가 비어')) && fresh.warnings.some(text => text.includes('기초시간표가 비어')), '무엇을 넣어야 하는지 알려 준다');
assert.equal(starterPlan({schoolName: 'a', className: 'b', grade: 3, useSampleTimetable: true}).templates[1].length, SAMPLE_PLAN.templates[1].length, '3·4학년은 예시 시간표로 시작할 수 있다');
assert.equal(starterPlan({schoolName: 'a', className: 'b', grade: 5, useSampleTimetable: true}).templates[1].length, 0, '다른 학년에는 예시 시간표를 넣지 않는다');
const filled = {...mine, days: [...mine.days, {date: '2026-07-22', kind: 'vacation' as const, name: '여름방학'}]};
assert.ok(hourStats(filled).schoolDays.year < hourStats(mine).schoolDays.year, '방학을 넣으면 수업일수가 준다');
assert.ok(hourStats(mine).warnings.some(text => text.includes('방학·재량휴업일')), '방학이 없으면 수업일수가 많다고 알린다');

// 저장 검사: 화면이 보낸 계획을 서버가 다시 확인한다.
assert.deepEqual(planInput(JSON.parse(JSON.stringify(mine))), mine, '시작 계획은 그대로 통과');
assert.equal(planInput({...SAMPLE_PLAN}).sample, false, '저장되는 계획은 예시 표시를 달 수 없다');
const bad = (patch: Record<string, unknown>, why: string) => assert.throws(() => planInput({...mine, ...patch}), PlanError, why);
bad({templates: {1: [{weekday: 1, period: 1, subject: 'kor'}, {weekday: 1, period: 1, subject: 'mat'}], 2: []}}, '같은 칸에 두 과목');
bad({templates: {1: [{weekday: 1, period: 1, subject: 'zzz'}], 2: []}}, '없는 교과');
bad({templates: {1: [{weekday: 6, period: 1, subject: 'kor'}], 2: []}}, '토요일 칸');
bad({templates: {1: [{weekday: 1, period: 9, subject: 'kor'}], 2: []}}, '하루 교시 수를 넘는 칸');
bad({semester2On: '2026-03-01'}, '학기 순서');
bad({days: [{date: '2025-12-01', kind: 'holiday', name: '밖'}]}, '학년도 밖 날짜');
bad({days: [{date: '2026-04-01', kind: 'holiday', name: 'a'}, {date: '2026-04-01', kind: 'off', name: 'b'}]}, '하루에 일정 둘');
bad({days: [{date: '2026-02-30', kind: 'holiday', name: '없는 날'}]}, '없는 날짜');
bad({className: ''}, '빈 학급 이름');
bad({subjects: mine.subjects.map(entry => entry.key === 'kor' ? {...entry, standard: {1: -1, 2: 0}} : entry)}, '음수 기준시수');
bad({subjects: [...mine.subjects, mine.subjects[0]]}, '같은 교과 두 번');

// 변경 요약: 무엇이 바뀌었는지 한 줄(재구성 내역의 연료).
const edited = {...setSlot(mine, 1, 1, 1, 'kor'), subjects: mine.subjects.map(entry => entry.key === 'kor' ? {...entry, standard: {1: 102, 2: 102}} : entry), days: filled.days};
assert.equal(changeSummary(mine, edited), '1학기 기초시간표 1칸 · 기준시수 1개 교과 · 학사일정 1건');
assert.equal(changeSummary(mine, mine), '', '바뀐 것이 없으면 기록하지 않는다');
assert.equal(changeSummary(mine, {...mine, className: '3학년 3반'}), '반 정보');

// 수업시수 센터: 하루짜리 바꾸기, 원인, 조절 제안, 국가 규칙.
const swapped = applyOverrides(SAMPLE_PLAN, [{date: '2026-05-06', period: 5, subject: 'kor', note: '시험'}]);
const swapStats = hourStats(swapped);
assert.equal(swapStats.rows.find(row => row.subject === 'kor')!.planned[1], stats.rows.find(row => row.subject === 'kor')!.planned[1] + 1, '하루 바꾸기로 국어 +1');
assert.equal(swapStats.total.planned[1], stats.total.planned[1], '전체 시수는 그대로');
assert.equal(applyOverrides(swapped, [{date: '2026-05-06', period: 5, subject: null}]).overrides!.length, 1, '같은 칸은 새 것이 덮는다');
assert.equal(hourStats(applyOverrides(SAMPLE_PLAN, [{date: '2026-05-06', period: 5, subject: null}])).total.planned[1], stats.total.planned[1] - 1, '비우면 한 시간 줄어든다');
const why = causes(SAMPLE_PLAN);
assert.ok(why.get('kor')!.some(cause => cause.date === '2026-05-05' && cause.kind === 'holiday' && cause.delta === -1), '어린이날 국어 -1이 원인으로 잡힌다');
assert.ok(why.get('pe')!.some(cause => cause.date === '2026-05-08' && cause.kind === 'event'), '운동회 단축으로 빠진 체육');
assert.ok(![...why.values()].flat().some(cause => cause.date >= '2026-07-22' && cause.date <= '2026-08-16'), '방학은 원인이 아니다');
assert.ok(causes(swapped).get('kor')!.some(cause => cause.kind === 'override' && cause.delta === 1), '바꾸기도 원인으로 보인다');
const short = stats.rows.find(row => row.diff[2] < 0)!;
const plan2 = suggestAdjust(SAMPLE_PLAN, short.subject, -short.diff[2], '2026-09-01', 2);
assert.equal(plan2.length, -short.diff[2], `${short.name} 2학기 부족분만큼 제안`);
assert.ok(plan2.every(change => change.subject === short.subject && change.date >= '2026-09-01'), '오늘 이후 날짜만');
const fixed = hourStats(applyOverrides(SAMPLE_PLAN, plan2));
assert.equal(fixed.rows.find(row => row.subject === short.subject)!.diff[2], 0, '적용하면 부족이 0');
assert.ok(fixed.rows.every(row => !row.hasStandard || row.diff[2] >= Math.min(0, stats.rows.find(other => other.subject === row.subject)!.diff[2])), '다른 교과를 새로 모자라게 만들지 않는다');
assert.equal(suggestAdjust(mine, 'kor', 3, '2026-09-01', 2).length, 0, '기준시수가 없으면 주고받지 않는다');
const checks = nationalChecks(SAMPLE_PLAN, stats);
assert.equal(checks.find(check => check.id === 'days')!.verdict, 'ok');
assert.ok(checks.some(check => check.id === 'band-pe') && checks.some(check => check.id === 'band-arts'), '3~4학년군 교과(군) 규칙');
assert.equal(checks.find(check => check.id === 'autonomy')!.verdict, 'info', '자율시간이 없으면 안내만');
const thin = nationalChecks({...SAMPLE_PLAN, templates: {1: SAMPLE_PLAN.templates[1].filter(slot => slot.subject !== 'pe'), 2: SAMPLE_PLAN.templates[2].filter(slot => slot.subject !== 'pe')}}, hourStats({...SAMPLE_PLAN, templates: {1: SAMPLE_PLAN.templates[1].filter(slot => slot.subject !== 'pe'), 2: SAMPLE_PLAN.templates[2].filter(slot => slot.subject !== 'pe')}}));
assert.equal(thin.find(check => check.id === 'band-pe')!.verdict, 'short', '체육을 빼면 감축 불가 경고');
assert.equal(nationalChecks({...mine, grade: 1, subjects: subjectsFor(1)}, hourStats({...mine, grade: 1, subjects: subjectsFor(1)})).find(check => check.id === 'band')!.verdict, 'info', '1~2학년은 확인 필요로만');
const withAuto = {...SAMPLE_PLAN, subjects: [...SAMPLE_PLAN.subjects, {key: 'auto1', name: '학교자율시간(우리 고장)', short: '자', tone: 'teal', standard: {1: 29, 2: 0}, units: {1: [], 2: []}}], templates: {1: [...SAMPLE_PLAN.templates[1].filter(slot => !(slot.weekday === 3 && slot.period === 5)), {weekday: 3, period: 5, subject: 'auto1'}], 2: SAMPLE_PLAN.templates[2]}};
assert.equal(nationalChecks(withAuto, hourStats(withAuto)).find(check => check.id === 'autonomy')!.verdict, hourStats(withAuto).rows.find(row => row.subject === 'auto1')!.planned[1] >= AUTONOMY_MIN['3-4'] ? 'ok' : 'short', '자율시간은 한 학기 최소 시수로 본다');
assert.throws(() => planInput({...mine, overrides: [{date: '2026-05-06', period: 1, subject: 'kor'}, {date: '2026-05-06', period: 1, subject: 'mat'}]}), PlanError, '같은 칸 두 번 바꾸기');
assert.throws(() => planInput({...mine, overrides: [{date: '2026-05-06', period: 1, subject: 'zzz'}]}), PlanError, '없는 과목으로 바꾸기');
assert.equal(changeSummary(mine, applyOverrides(mine, [{date: '2026-05-06', period: 1, subject: 'kor'}])), '하루 시간표 바꾸기 1건');

// 업무 공간 시간표 가져오기: 이름·줄임말·별칭으로 맞추고, 칸 밖·중복·모르는 글은 넣지 않는다.
const mapped = templateFromSlots([{day: 1, period: 1, subject: '수학'}, {day: 1, period: 1, subject: '국어'}, {day: 2, period: 3, subject: '체'}, {day: 3, period: 2, subject: '바생'}, {day: 4, period: 8, subject: '국어'}, {day: 5, period: 1, subject: '영어(원어민)'}, {day: 5, period: 2, subject: '학급회의'}], subjectsFor(3), 6);
assert.deepEqual(mapped.template, [{weekday: 1, period: 1, subject: 'mat'}, {weekday: 2, period: 3, subject: 'pe'}, {weekday: 5, period: 1, subject: 'eng'}], '3학년: 바생은 없는 교과라 빠진다');
assert.deepEqual(mapped.unmatched, ['바생', '학급회의']);
assert.deepEqual(templateFromSlots([{day: 3, period: 2, subject: '바른 생활'}], subjectsFor(1), 6).template, [{weekday: 3, period: 2, subject: 'bar'}], '1학년 통합교과');
const fromSpace = starterPlan({schoolName: 'a', className: 'b', grade: 4, useSampleTimetable: true, workspaceSlots: [{day: 1, period: 1, subject: '과학'}]});
assert.deepEqual(fromSpace.templates[1], [{weekday: 1, period: 1, subject: 'sci'}], '업무 공간 시간표가 예시 시간표보다 먼저');
assert.deepEqual(fromSpace.templates[2], fromSpace.templates[1]);

// 학교 학사일정(나이스·공휴일): 주말 버림, 공휴일·방학·재량휴업·학년 행사 구분, 공휴일은 천문연구원 값이 이김.
const row = (date: string, name: string, sbtr: string, grades = '') => ({AA_YMD: date, EVENT_NM: name, SBTR_DD_SC_NM: sbtr, ...(grades ? Object.fromEntries(['ONE', 'TW', 'THREE', 'FR', 'FIV', 'SIX'].map((g, i) => [`${g}_GRADE_EVENT_YN`, grades[i] === '1' ? 'Y' : 'N'])) : {})});
const neis = neisDays([
  row('20260301', '3·1절', '공휴일'), row('20260302', '대체공휴일', '공휴일'), row('20260303', '입학식', '해당없음', '100000'), row('20260304', '개교기념일', '휴업일'),
  row('20260307', '토요휴업일', '휴업일'), row('20260722', '여름방학', '휴업일'), row('20260410', '3학년 현장체험학습', '해당없음', '001000'), row('20260303', '시업식', '해당없음'),
], 3);
assert.deepEqual(neis, [
  {date: '2026-03-02', kind: 'holiday', name: '대체공휴일'}, {date: '2026-03-03', kind: 'event', name: '시업식'}, {date: '2026-03-04', kind: 'off', name: '개교기념일'},
  {date: '2026-04-10', kind: 'event', name: '3학년 현장체험학습'}, {date: '2026-07-22', kind: 'vacation', name: '여름방학'},
], '3학년: 1학년 입학식·주말·토요휴업일은 빠진다');
const kasi = holidayDays([{locdate: 20260302, dateName: '삼일절 대체공휴일', isHoliday: 'Y'}, {locdate: '20260505', dateName: '어린이날', isHoliday: 'Y'}, {locdate: 20260308, dateName: '일요일', isHoliday: 'Y'}, {locdate: 20260415, dateName: '식목일', isHoliday: 'N'}]);
assert.deepEqual(kasi.map(day => day.date), ['2026-03-02', '2026-05-05']);
assert.equal(schoolDays(neis, kasi).find(day => day.date === '2026-03-02')!.name, '삼일절 대체공휴일', '공휴일 이름은 천문연구원 값');
const merged = mergeSchoolDays([{date: '2026-03-02', kind: 'holiday', name: '삼일절 대체공휴일'}, {date: '2026-03-04', kind: 'event', name: '우리 반 생일잔치'}], schoolDays(neis, kasi), '2026-03-02', '2027-02-28');
assert.equal(merged.days.find(day => day.date === '2026-03-04')!.name, '우리 반 생일잔치', '선생님이 넣은 날은 지킨다');
assert.equal(merged.kept, 1);
assert.ok(merged.days.some(day => day.date === '2026-07-22' && day.kind === 'vacation'));
// 다시 받기: 처음, 3월 1일·8월 1일을 지난 뒤 한 번, [다시 받기]는 10분 간격.
assert.equal(needsRefresh(null, new Date('2026-05-01T00:00:00+09:00')), true);
assert.equal(needsRefresh('2026-03-05T00:00:00Z', new Date('2026-05-01T00:00:00+09:00')), false, '학기 중에는 매일 받지 않는다');
assert.equal(needsRefresh('2026-02-20T00:00:00Z', new Date('2026-03-02T00:00:00+09:00')), true, '3월이 되면 한 번');
assert.equal(needsRefresh('2026-07-20T00:00:00Z', new Date('2026-08-02T00:00:00+09:00')), true, '8월이 되면 한 번');
assert.equal(needsRefresh(new Date(Date.now() - 60_000).toISOString(), new Date(), true), false, '다시 받기는 10분 간격');
assert.equal(needsRefresh(new Date(Date.now() - 11 * 60_000).toISOString(), new Date(), true), true);
assert.throws(() => schoolInput({atpt: 'T10', code: '12', name: 'x'}), /학교/);
assert.deepEqual(schoolInput({atpt: 'T10', code: '9296040', name: ' 제주북초등학교 ', extra: 1}), {atpt: 'T10', code: '9296040', name: '제주북초등학교'});

// 화면·베리 계획 글에는 다른 회사 프로그램 이름을 쓰지 않는다.
const shownText = [...FEATURES.flatMap(feature => [feature.name, feature.want, feature.limit, feature.ours, sectionName(feature.section)]), ...TABS.flatMap(tab => [tab.name, tab.summary]), ...STEPS.map(step => step.name), ...BERRY_TASKS.flatMap(task => [task.title, task.prompt, task.result, task.changes, ...task.steps])].join(' ');
assert.ok(!/스쿨마스터|schoolmaster/i.test(shownText), '화면 글에 스쿨마스터가 없다');
// 베리 계획: 단계가 있고, 기능 카드의 [베리]는 실제 도구에 맞는 단계를 보여 준다.
assert.ok(BERRY_TASKS.every(task => task.steps.length >= 2 && task.prompt && task.result && task.changes), '계획마다 단계·받는 것·자료 변화');
for (const feature of FEATURES.filter(entry => entry.berry)) assert.ok(!featureTask(feature).steps.includes('필요한 자료를 읽어요'), `${feature.id}: ${feature.berry} 도구 단계 설명이 있다`);

console.log('curriculum tests passed');
