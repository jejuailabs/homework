import assert from 'node:assert/strict';
import {LogInputError, SUMMARY_INSTRUCTIONS, checkSummary, logInput, maskName, neisBytes, summaryMaterial} from './policy';

const today = '2026-11-25';
assert.deepEqual(logInput({studentId: 's1', body: ' 친구를 도와줌 ', kind: 'praise'}, today), {studentId: 's1', date: today, kind: 'praise', body: '친구를 도와줌', attachmentIds: []});
assert.equal(logInput({studentId: 's1', body: 'x', kind: 'weird'}, today).kind, 'note');
assert.equal(logInput({studentId: 's1', attachmentIds: ['abcdefghijkl1234']}, today).body, '', 'a file alone is a record');
assert.throws(() => logInput({studentId: 's1'}, today), LogInputError);
assert.throws(() => logInput({body: 'x'}, today), /학생/);
assert.throws(() => logInput({studentId: 's1', body: 'x', date: '2026-11-26'}, today), /날짜/, 'no future dates');
assert.throws(() => logInput({studentId: 's1', body: 'x', date: '2026-02-30'}, today), /날짜/);
assert.throws(() => logInput({studentId: 's1', body: 'x', attachmentIds: ['../etc']}, today), /파일/);

assert.equal(maskName('김민수가 발표함. 민수는 꼼꼼함.', '김민수'), '이 학생가 발표함. 이 학생는 꼼꼼함.');
assert.equal(maskName('이솔이 도와줌', '이솔'), '이 학생이 도와줌');
const material = summaryMaterial([{date: '2026-03-02', label: '칭찬', text: '김민수 발표'}, {date: '2026-05-01', label: '관찰', text: '모둠 활동\n주도'}], '김민수');
assert.equal(material, '[2026-03-02] (칭찬) 이 학생 발표\n[2026-05-01] (관찰) 모둠 활동 주도');
assert.equal(summaryMaterial([{date: '2026-01-01', label: 'a', text: 'old'}, {date: '2026-02-01', label: 'a', text: 'new'}], '홍길동', 30), '[2026-02-01] (a) new', 'the newest records win the budget');

// 기재요령 150쪽: 한글 3, 영문·숫자 1, 엔터 1.
assert.equal(neisBytes('발표함'), 9);
assert.equal(neisBytes('AB 1\n'), 5);
assert.equal(neisBytes('가\r\n나'), 7, 'a Windows line break is one Enter');
const good = checkSummary('모둠 활동에서 친구의 의견을 끝까지 듣고 먼저 칭찬함. 스스로 계획표를 만들어 과제를 제때 해내는 습관이 자리 잡음. 앞으로의 성장이 기대됨.', '김민수');
assert.ok(good.checks.every(c => c.ok), JSON.stringify(good.checks));
assert.equal(good.bytes, neisBytes('모둠 활동에서 친구의 의견을 끝까지 듣고 먼저 칭찬함. 스스로 계획표를 만들어 과제를 제때 해내는 습관이 자리 잡음. 앞으로의 성장이 기대됨.'));
const bad = checkSummary('김민수는 교내 글쓰기 대회에서 금상을 받았고 학원 숙제도 성실히 함. 수업 태도가 탁월함. 다만 산만함. 친구들과 잘 지냅니다!', '김민수');
const failed = (label: string) => bad.checks.find(c => c.label.startsWith(label))!;
assert.deepEqual(failed('기재할 수 없는').found, ['대회', '금상', '학원']);
assert.deepEqual(failed('부정적인').found, ['산만']);
assert.deepEqual(failed('부풀린').found, ['탁월']);
assert.equal(failed('문장 끝').ok, false, '~니다 and ! are not 생활기록부 endings');
assert.ok(failed('이름').found!.includes('김민수'));
assert.equal(checkSummary('민수가 발표함.', '김민수').checks.find(c => c.label.startsWith('이름'))!.ok, false, 'the given name alone is caught');
assert.equal(checkSummary('', '').checks.find(c => c.label.startsWith('문장 끝'))!.ok, false, 'an empty draft never passes');
assert.ok(checkSummary('스스로 해결 방법을 찾음. 친구와 함께 앎.').checks.every(c => c.ok), '받침 ㅁ·ㄻ endings both pass');
assert.match(SUMMARY_INSTRUCTIONS, /기재요령/);
assert.match(SUMMARY_INSTRUCTIONS, /대회/);
console.log('student-log policy tests passed');
