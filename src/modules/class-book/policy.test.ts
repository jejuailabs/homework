import test from 'node:test';
import assert from 'node:assert/strict';
import {bookInput, classBookAllowed, durationLabel, estimateSeconds, fileName, jobView, periodLabel, schoolYear, secondsLeft, type StoredJob} from './policy';

const good = {kind: 'class', studentId: '', template: 'gallery', from: '2026-03-01', to: '2027-02-28', title: ' 우리가 자란 한 해 ', teacher: '', letter: '', closing: '끝\r\n인사', formats: ['ebook', 'print', 'x']};
test('book settings are cleaned and wrong ones refused in Korean', () => {
  const input = bookInput(good);
  assert.equal(input.title, '우리가 자란 한 해'); assert.equal(input.closing, '끝\n인사'); assert.deepEqual(input.formats, ['print', 'ebook']);
  assert.equal(bookInput({...good, kind: 'class', studentId: 's1'}).studentId, '', 'a class book never carries one child');
  assert.equal(bookInput({...good, kind: 'student', studentId: 's1'}).studentId, 's1');
  for (const bad of [null, [], {...good, kind: 'x'}, {...good, kind: 'student'}, {...good, kind: 'student', studentId: '../a'}, {...good, template: 'poster'}, {...good, from: '2027-03-01'}, {...good, from: '2026-02-30'}, {...good, to: ''}, {...good, formats: []}, {...good, title: ' '}, {...good, title: 'a'.repeat(41)}, {...good, closing: 'a'.repeat(2001)}])
    assert.throws(() => bookInput(bad), /요\.$/);
});
test('every teacher can make books, never a student, and it can be closed again', () => {
  assert.deepEqual(['student', 'teacher', 'admin', 'superadmin'].map(r => classBookAllowed(r, undefined)), [false, true, true, true]);
  assert.deepEqual(['student', 'teacher', 'admin'].map(r => classBookAllowed(r, 'admin')), [false, false, true]);
  assert.equal(classBookAllowed('superadmin', 'off'), false);
});
test('a school year runs from March to the end of February', () => {
  assert.deepEqual(schoolYear('2026-12-22'), {from: '2026-03-01', to: '2027-02-28'});
  assert.deepEqual(schoolYear('2028-02-29'), {from: '2027-03-01', to: '2028-02-29'});
  assert.equal(periodLabel('2026-03-01', '2027-02-28'), '2026. 3. ~ 2027. 2.');
});
const job = (patch: Partial<StoredJob> = {}): StoredJob => ({ownerUid: 'u', classId: 'c', title: 't', kind: 'class', studentId: '', studentName: '', status: 'working', version: 0, requestHash: '', works: 10, pages: 60, parts: 4, partsDone: 2, estimate: 600, createdAt: '', updatedAt: '2026-12-22T00:00:00Z', startedAt: '2026-12-22T00:00:00Z', finishedAt: '', expiresAt: '', leaseUntil: 0, lease: '', files: [], spine: 0, error: '', broken: [], dispatchError: false, attempts: 1, ...patch});
const t0 = Date.parse('2026-12-22T00:00:00Z');
test('progress, time left and stalled work', () => {
  const view = jobView('j', job(), t0 + 100_000);
  assert.equal(view.percent, 46); assert.equal(view.retryable, false);
  assert.equal(secondsLeft(view, t0 + 92_000), 108);
  assert.equal(secondsLeft({...view, percent: 0}, t0 + 100_000), 500);
  assert.equal(secondsLeft({...view, startedAt: ''}, t0), 600);
  assert.equal(secondsLeft({...view, status: 'ready'}, t0), 0);
  assert.equal(jobView('j', job({partsDone: 4}), t0).joining, true);
  assert.equal(jobView('j', job({leaseUntil: t0 + 300_000}), t0 + 21 * 60_000).retryable, true);
  assert.equal(jobView('j', job({status: 'queued', dispatchError: true}), t0).retryable, true);
  assert.match(jobView('j', job({status: 'failed', error: 'BOOK_PICTURE', broken: [{id: 'w1', title: '집'}]}), t0).message, /그 작품을 빼고/);
  assert.equal(estimateSeconds(1600, 430, 2), 404); assert.equal(estimateSeconds(64, 38, 2), 63);
  assert.deepEqual([20, 61, 3600, 5000].map(durationLabel), ['1분 안', '약 2분', '약 1시간', '약 1시간 24분']);
});
test('file names are safe', () => {
  assert.equal(fileName('우리/가: "자란"', '김하람', 'cover'), '우리 가 자란 _김하람_인쇄용_표지.pdf');
});
