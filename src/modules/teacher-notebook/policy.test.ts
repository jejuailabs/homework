import assert from 'node:assert/strict';
import {maskOtherNames, accessConfig, afterFailure, blockedFor, entryInput, passwordInput, passwordLock, todoInput, findMentions, mentionQuery, monthRange, notebookAllowed, notebookDate, recentAuthentication, reportCsv, reportRange, unlockToken, verifyUnlock, UNLOCK_SECONDS} from './policy';

const roster = [
  {id: 'c1', name: '3-1', students: [{id: 's1', name: '김민준', number: 1}, {id: 's2', name: '김민준호', number: 2}, {id: 's3', name: '이서연', number: 3}]},
  {id: 'c2', name: '3-2', students: [{id: 's9', name: '이서연', number: 4}, {id: 's8', name: '박지우', number: 5}]},
];

assert.equal(notebookDate('2026-10-27'), '2026-10-27');
assert.throws(() => notebookDate('2026-02-30'));
assert.throws(() => notebookDate('26-10-27'));
assert.deepEqual(monthRange('2026-02'), {from: '2026-02-01', to: '2026-02-28'});
assert.deepEqual(monthRange('2028-02'), {from: '2028-02-01', to: '2028-02-29'});
assert.throws(() => monthRange('2026-13'));
assert.throws(() => reportRange('2026-10-02', '2026-10-01'));
assert.throws(() => reportRange('2025-01-01', '2026-10-01'));

const entry = entryInput({date: '2026-10-27', body: ' 발표 적극적\r\n', students: [{classId: 'c1', studentId: 's1'}, {classId: 'c1', studentId: 's1'}], tags: ['life', 'learning', 'life']});
assert.equal(entry.body, '발표 적극적');
assert.equal(entry.students.length, 1, 'duplicate students collapse');
assert.deepEqual(entry.tags, ['learning', 'life'], 'tags keep catalog order');
assert.equal(entry.sensitive, false);
assert.equal(entryInput({date: '2026-10-27', body: '병원 다녀옴', tags: ['health']}).sensitive, true, 'health is always sensitive');
assert.equal(entryInput({date: '2026-10-27', body: '메모', sensitive: true}).sensitive, true);
assert.throws(() => entryInput({date: '2026-10-27', body: '   '}));
assert.throws(() => entryInput({date: '2026-10-27', body: 'x'.repeat(4001)}));
assert.throws(() => entryInput({date: '2026-10-27', body: 'x', tags: ['secret']}));
assert.throws(() => entryInput({date: '2026-10-27', body: 'x', students: [{classId: 'c/1', studentId: 's1'}]}));

const mentions = findMentions('@김민준 발표 좋음. @김민준호가 도움. @박지우랑 놀이, @이서연 결석, 메일 a@b.com', roster);
assert.deepEqual(mentions.found, [{classId: 'c1', studentId: 's1'}, {classId: 'c1', studentId: 's2'}, {classId: 'c2', studentId: 's8'}]);
assert.deepEqual(mentions.ambiguous, ['이서연'], 'same name in two classes is left to the teacher');
assert.deepEqual(findMentions('@김민준이 오늘', roster).found, [{classId: 'c1', studentId: 's1'}], 'a particle may follow the name');
assert.deepEqual(findMentions('@김민준씨', roster).found, [], 'other text glued to the name does not match');

assert.deepEqual(mentionQuery('오늘 @김민', 7), {start: 3, query: '김민'});
assert.equal(mentionQuery('오늘 @김민 발표', 10), null, 'a space ends the mention');
assert.equal(mentionQuery('mail a@b', 8), null, 'an email address is not a mention');

assert.deepEqual(accessConfig(undefined), {mode: 'off', teacherUids: []});
assert.equal(notebookAllowed(accessConfig(undefined), 't1', 'teacher'), false, 'off by default');
assert.equal(notebookAllowed(accessConfig(undefined), 'a1', 'superadmin'), true);
assert.equal(notebookAllowed(accessConfig({mode: 'allowlist', teacherUids: ['t1']}), 't1', 'teacher'), true);
assert.equal(notebookAllowed(accessConfig({mode: 'allowlist', teacherUids: ['t1']}), 't2', 'teacher'), false);
assert.equal(notebookAllowed(accessConfig({mode: 'all'}), 't2', 'student'), false);
assert.equal(notebookAllowed(accessConfig({mode: 'all'}), 'a1', 'admin', 'true'), false, 'kill switch wins');

const key = Buffer.alloc(32, 7), other = Buffer.alloc(32, 8), at = 1_800_000_000;
const token = unlockToken(key, 'teacher1', at);
assert.equal(verifyUnlock(key, token.value, 'teacher1', at + 10), at + UNLOCK_SECONDS);
assert.equal(verifyUnlock(key, token.value, 'teacher2', at + 10), null, 'bound to the teacher');
assert.equal(verifyUnlock(other, token.value, 'teacher1', at + 10), null, 'signed by the server key');
assert.equal(verifyUnlock(key, token.value, 'teacher1', at + UNLOCK_SECONDS), null, 'expires');
assert.equal(verifyUnlock(key, token.value.replace(String(at + UNLOCK_SECONDS), String(at + UNLOCK_SECONDS + 999)), 'teacher1', at), null, 'expiry cannot be extended');
assert.equal(verifyUnlock(key, undefined, 'teacher1', at), null);
assert.equal(recentAuthentication(at - 200, at), true);
assert.equal(recentAuthentication(at - 400, at), false);
assert.equal(recentAuthentication('x', at), false);

const csv = reportCsv([{id: 'e1', date: '2026-10-27', body: '=SUM(A1) "따옴표"', students: [{classId: 'c1', studentId: 's1'}], tags: ['learning'], sensitive: false, createdAt: '', updatedAt: ''}], new Map([['c1_s1', '김민준']]), {learning: '학습'});
assert.ok(csv.startsWith('﻿'));
assert.ok(csv.includes(`"'=SUM(A1) ""따옴표"""`), 'formulas are neutralized and quotes escaped');
assert.ok(csv.includes('"김민준"'));
// Notebook password
assert.equal(passwordInput('berry-2026'), 'berry-2026');
assert.throws(() => passwordInput('12345'), /6~64/);
assert.throws(() => passwordInput('123456'), /쉬운/);
assert.throws(() => passwordInput('aaaaaaaa'), /쉬운/);
assert.throws(() => passwordInput(123456), /입력/);
assert.equal(passwordLock(undefined), null);
assert.equal(passwordLock({salt: '', hash: 'x'}), null);
const lock = passwordLock({salt: 's', hash: 'h'})!;
assert.deepEqual({failures: lock.failures, blockedUntil: lock.blockedUntil}, {failures: 0, blockedUntil: 0});
let tries = lock;
for (let i = 1; i < 5; i++) {tries = {...tries, ...afterFailure(tries, 1000)}; assert.equal(tries.failures, i); assert.equal(tries.blockedUntil, 0);}
tries = {...tries, ...afterFailure(tries, 1000)};
assert.deepEqual({failures: tries.failures, blockedUntil: tries.blockedUntil}, {failures: 0, blockedUntil: 1600}, 'fifth wrong try blocks ten minutes');
assert.equal(blockedFor(tries, 1000), 600);
assert.equal(blockedFor(tries, 1700), 0);
// To-dos
assert.deepEqual(todoInput({text: '  가정통신문   걷기 ', due: '2026-11-21'}), {text: '가정통신문 걷기', due: '2026-11-21', done: false});
assert.deepEqual(todoInput({text: '회의', due: '', done: true}), {text: '회의', due: null, done: true});
assert.throws(() => todoInput({text: '  '}), /할 일/);
assert.throws(() => todoInput({text: 'x', due: '2026-13-01'}), /기한/);
assert.throws(() => todoInput({text: 'x'.repeat(201)}), /200/);
// 평어 초안 재료: 친구 이름(성 뗀 이름 포함)과 @를 지우고, 이 학생 이름은 남긴다(뒤에서 "이 학생"으로 바뀐다).
assert.equal(maskOtherNames('@김민준이랑 @이서연에게 블록을 나눠 줌. 민준이가 고마워함. 박지호도 웃음.', ['김민준', '이서연', '박지호'], '박지호'), '친구이랑 친구에게 블록을 나눠 줌. 친구이가 고마워함. 박지호도 웃음.');
assert.equal(maskOtherNames('김민준호와 김민준', ['김민준', '김민준호'], '이서연'), '친구와 친구', '긴 이름부터 지운다');
assert.equal(maskOtherNames('서연이가 도움', ['이서연', '김서연'], '김서연'), '서연이가 도움', '이 학생과 같은 이름 부분은 남긴다');
console.log('teacher notebook policy tests passed');
