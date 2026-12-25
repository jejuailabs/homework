import assert from 'node:assert/strict';
import {MAX_TEXT, PaperError, TEMPLATES, cleanText, noteInput, noteKey, paperAccess, paperAllowed, paperSettings, progress, receivedView, statusInput, templateOf, type NoteDoc, type Pupil} from './policy';

const roster: Pupil[] = [1, 2, 3].map(number => ({id: `s${number}`, number, name: `학생${number}`, character: 'cat'}));
const note = (fromId: string, toId: string, extra: Partial<NoteDoc> = {}): NoteDoc => ({paperId: 'p', classId: 'c', fromId, toId, text: `${fromId}->${toId}`, font: 0, anonymous: false, hidden: false, createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z', ...extra});

// 꾸미기 모양 9종, 이름·보내기 말이 모두 있다
assert.equal(TEMPLATES.length, 9);
assert.equal(new Set(TEMPLATES.map(t => t.id)).size, 9);
for (const t of TEMPLATES) assert.ok(t.name && t.send && t.jerry && t.jurry);
assert.equal(templateOf('nope').id, 'tree');

// 글 정리: 제어 문자 제거, 길이 제한
assert.equal(cleanText(' 안녕\u200b\n\n\n\n고마워 ', 50, '쪽지'), '안녕\n\n고마워');
assert.throws(() => cleanText('   ', 50, '쪽지'), PaperError);
assert.throws(() => cleanText('가'.repeat(MAX_TEXT + 1), MAX_TEXT, '쪽지'), PaperError);
assert.equal(cleanText('😀'.repeat(10), 10, '쪽지').length, 20);

// 설정: 만들 때는 기본값, 고칠 때는 보낸 값만
assert.deepEqual(paperSettings({}, true), {title: '우리 반 롤링페이퍼', template: 'tree', anonymous: true});
assert.deepEqual(paperSettings({template: 'sea'}, false), {template: 'sea'});
assert.deepEqual(paperSettings({anonymous: false, title: '졸업\n축하'}, false), {title: '졸업 축하', anonymous: false});
assert.throws(() => paperSettings({template: 'x'}, false), PaperError);
assert.throws(() => paperSettings({anonymous: 'yes'}, false), PaperError);
assert.equal(statusInput('revealed'), 'revealed');
assert.throws(() => statusInput('closed'), PaperError);

// 쪽지: 익명은 허락한 판에서만
assert.deepEqual(noteInput({text: '고마워', font: 3, anonymous: true}, true), {text: '고마워', font: 3, anonymous: true});
assert.throws(() => noteInput({text: '고마워', anonymous: true}, false), PaperError);
assert.throws(() => noteInput({text: '고마워', font: 6}, true), PaperError);
assert.throws(() => noteInput({text: '고마워', font: 1.5}, true), PaperError);
assert.equal(noteKey('p', 's1', 's2'), 'p_s1_s2');

// 진행: 숨긴 쪽지는 받은 수에서 빠지고, 명단 밖·자기 자신 쪽지는 세지 않는다
const notes = [note('s1', 's2'), note('s1', 's3'), note('s2', 's1', {hidden: true}), note('s3', 's3'), note('gone', 's1'), note('teacher', 's3')];
const state = progress(roster, notes);
assert.equal(state.friends, 2);
assert.deepEqual(state.students.find(row => row.id === 's1'), {id: 's1', wrote: 2, received: 0, teacher: false});
assert.deepEqual(state.students.find(row => row.id === 's3'), {id: 's3', wrote: 0, received: 1, teacher: true});
assert.equal(state.notes, 3);
assert.deepEqual(state.empty, ['s1']);
assert.equal(state.done, 1);

// 받은 쪽지 화면: 숨긴 것 빼고, 익명이면 쓴 사람 없음, 선생님 쪽지는 따로
const view = receivedView([note('s1', 's3', {anonymous: true}), note('s2', 's3', {createdAt: '2026-12-20T00:00:00.000Z'}), note('s2', 's1'), note('teacher', 's3'), note('s1', 's3', {fromId: 's9'}), {...note('s2', 's3'), fromId: 's2', hidden: true, toId: 's3', paperId: 'q'}], 's3', roster);
assert.equal(view.teacher?.text, 'teacher->s3');
assert.deepEqual(view.notes.map(item => item.from?.name ?? '익명'), ['학생2', '익명']);
assert.ok(view.notes.every(item => !('fromId' in item) && /^\d+$/.test(item.id)));
assert.equal(view.notes[1].from, null);

// 열림 설정: 문서가 없으면 관리자만
assert.equal(paperAllowed(paperAccess(undefined), 'u1', 'teacher'), false);
assert.equal(paperAllowed(paperAccess(undefined), 'u1', 'admin'), true);
assert.equal(paperAllowed(paperAccess({mode: 'allowlist', teacherUids: ['u1']}), 'u1', 'teacher'), true);
assert.equal(paperAllowed(paperAccess({mode: 'all'}), 'u2', 'teacher'), true);
assert.equal(paperAllowed(paperAccess({mode: 'all'}), 'u2', 'student'), false);
assert.equal(paperAllowed(paperAccess({mode: 'all'}), 'u2', 'admin', 'true'), false);
assert.equal(paperAllowed(paperAccess({mode: 'weird'}), 'u2', 'teacher'), false);

console.log('rolling-paper policy tests passed');
