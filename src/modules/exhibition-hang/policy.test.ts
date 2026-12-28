import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HANG_MAX, HANG_TRIES, HangError, aboutExhibition, assign, hangItems, hangKey, hangRoom, hangState, pendingItems, planItems, readFileName, settleHang, withNames,
  type HangJob, type HangStudent,
} from './policy';

const roster: HangStudent[] = [{id: 's1', number: 1, name: '김하늘'}, {id: 's2', number: 2, name: '이유'}, {id: 's3', number: 3, name: '장유석'}, {id: 's4', number: 4, name: '박서준'}, {id: 's5', number: 5, name: '박서준'}];
const today = '2026-12-28';
const item = (attachmentId: string, patch = {}) => ({attachmentId, title: '봄동산', artistName: '', studentId: '', artworkDate: today, replace: false, ...patch});
const job = (patch: Partial<HangJob> = {}): HangJob => ({room: {id: 'r1', title: '봄동산', className: '3-2', classId: 'c1'}, items: [item('a'), item('b'), item('c')], done: [], failed: [], tries: {}, blocked: null, createdAt: '', updatedAt: '', ...patch});

test('a file name gives the pupil and the title, and camera names give nothing', () => {
  assert.deepEqual(readFileName('장유석.jpg', roster), {title: '', studentId: 's3', artistName: '장유석'});
  assert.deepEqual(readFileName('3번 장유석_봄동산 산책.jpg', roster), {title: '봄동산 산책', studentId: 's3', artistName: '장유석'});
  assert.deepEqual(readFileName('03장유석.jpeg', roster), {title: '', studentId: 's3', artistName: '장유석'});
  assert.deepEqual(readFileName('장유석(2).jpg', roster), {title: '', studentId: 's3', artistName: '장유석'});
  assert.equal(readFileName('장유석.jpg'.normalize('NFD'), roster).studentId, 's3', 'a name typed on a Mac (decomposed letters) is the same name');
  for (const name of ['IMG_0312.jpg', 'KakaoTalk_20261228_130501.jpg', 'KakaoTalk_Photo_2026-12-28-13-05-01 001.jpeg', '20261228_101112.jpg', 'DSC01234.JPG', 'image.jpg', '사진 (3).png', '3F2504E0-4F89-11D3-9A0C-0305E82C3301.jpeg']) {
    assert.deepEqual(readFileName(name, roster), {title: '', studentId: '', artistName: ''}, name);
  }
  assert.deepEqual(readFileName('우리_동네_지도.png', roster), {title: '우리 동네 지도', studentId: '', artistName: ''});
});

test('only a whole word that is exactly one pupil links a photo', () => {
  assert.equal(readFileName('이유식 만들기.jpg', roster).studentId, '', '이유 inside another word is not the pupil');
  assert.equal(readFileName('박서준.jpg', roster).studentId, '', 'two pupils share the name: the teacher picks');
  assert.equal(readFileName('김하늘 장유석 같이.jpg', roster).studentId, '', 'two pupils on one photo: the teacher picks');
});

test('the plan fills title, pupil and day, and links a pupil once', () => {
  const rows = planItems([{id: 'a', name: '장유석.jpg', takenOn: '2026-12-21'}, {id: 'b', name: '장유석(1).jpg'}, {id: 'c', name: 'IMG_1.jpg', takenOn: '2027-03-01'}, {id: 'd', name: '바다.jpg', hung: true}], roster, {title: '봄동산'}, today);
  assert.deepEqual(rows.map(row => [row.title, row.studentId, row.artistName, row.artworkDate, row.hung]), [['봄동산', 's3', '장유석', '2026-12-21', false], ['봄동산', '', '장유석', today, false], ['봄동산', '', '', today, false], ['바다', '', '', today, true]]);
  assert.ok(rows.every(row => !row.replace), 'nothing is replaced unless the teacher says so');
});

test('names read off the pictures only fill what is empty', () => {
  const rows = withNames([item('a', {studentId: 's3', artistName: '장유석'}), item('b'), item('c'), item('d'), item('e')], {a: '김하늘', b: '장유석', c: '김 하늘', d: '홍길동', e: ''}, roster);
  assert.deepEqual(rows.map(row => [row.studentId, row.artistName]), [['s3', '장유석'], ['', '장유석'], ['s1', '김하늘'], ['', '홍길동'], ['', '']]);
});

test('choosing a pupil for one photo takes them off the other', () => {
  const rows = assign([item('a', {studentId: 's3', artistName: '장유석', replace: true}), item('b')], 'b', roster[2]);
  assert.deepEqual(rows.map(row => [row.studentId, row.artistName, row.replace]), [['', '장유석', false], ['s3', '장유석', false]]);
  assert.deepEqual(assign(rows, 'b', null).map(row => [row.studentId, row.artistName]), [['', '장유석'], ['', '']]);
});

test('the confirmed list is checked again on the server', () => {
  assert.deepEqual(hangItems([{attachmentId: 'a', title: ' 봄 동산 ', studentId: 's1', replace: true, artworkDate: '2026-12-21', extra: 1}], today), [{attachmentId: 'a', title: '봄 동산', artistName: '', studentId: 's1', artworkDate: '2026-12-21', replace: true}]);
  assert.equal(hangItems([item('a', {studentId: 's1'}), item('b', {studentId: 's1', replace: true})], today)[1].studentId, '', 'a pupil named twice keeps the first photo');
  assert.equal(hangItems([item('a', {replace: true})], today)[0].replace, false, 'nobody to replace without a pupil');
  for (const bad of [null, [], [{}], [item('a', {title: ' '})], [item('a', {artworkDate: '2026-02-30'})], [item('a'), item('a')], [item('../x')], Array.from({length: HANG_MAX + 1}, (_, index) => item(`p${index}`))]) assert.throws(() => hangItems(bad, today), HangError);
  assert.equal(hangItems(Array.from({length: HANG_MAX}, (_, index) => item(`p${index}`)), today).length, 30);
  assert.deepEqual(hangRoom({id: 'r1', title: 'x'}), {id: 'r1'});
  assert.deepEqual(hangRoom({classId: 'c1', title: ' 새 방 '}), {classId: 'c1', title: '새 방'});
  for (const bad of [null, {}, {classId: 'c1'}, {title: '새 방'}, {id: 'a/b'}]) assert.throws(() => hangRoom(bad), HangError);
  assert.throws(() => hangKey('short'), HangError);
});

test('passing trouble is tried again, a real refusal is named, a full room stops the batch', () => {
  let current = job();
  current = {...current, ...settleHang(current, [{attachmentId: 'a', ok: true}, {attachmentId: 'b', ok: false, retry: true, reason: '잠시 뒤'}, {attachmentId: 'c', ok: false, retry: false, reason: '사진이 아니에요'}])};
  assert.deepEqual([current.done, current.failed, pendingItems(current).map(row => row.attachmentId)], [['a'], [{attachmentId: 'c', reason: '사진이 아니에요'}], ['b']]);
  for (let round = 1; round < HANG_TRIES; round++) current = {...current, ...settleHang(current, [{attachmentId: 'b', ok: false, retry: true, reason: '잠시 뒤'}])};
  assert.equal(pendingItems(current).length, 0, 'after three tries it counts as failed');
  assert.deepEqual(hangState('k', current).failed.map(row => row.attachmentId), ['c', 'b']);
  // Another window hung it meanwhile: done wins over failed.
  assert.deepEqual(settleHang(current, [{attachmentId: 'b', ok: true}]).failed.map(row => row.attachmentId), ['c']);
  assert.deepEqual(settleHang(job({done: ['a']}), [{attachmentId: 'a', ok: false, retry: false, reason: 'x'}]).failed, []);
  const full = {...job(), ...settleHang(job(), [{attachmentId: 'a', ok: true}, {attachmentId: 'b', ok: false, block: true, reason: '가득 찼어요'}])};
  assert.deepEqual([full.blocked, hangState('k', full).left, hangState('k', full).failed.length], ['가득 찼어요', 2, 0], 'the rest waits for the teacher, nothing is lost');
});

test('a message about a room keeps its photos unread', () => {
  for (const text of ['이 사진들 봄동산 전시실에 걸어 줘', '전시해줘', '이거 걸어줘']) assert.ok(aboutExhibition(text), text);
  for (const text of ['이 공문 요약해 줘', '걸어서 학교 가는 학생 몇 명이야', '']) assert.ok(!aboutExhibition(text), text);
});
