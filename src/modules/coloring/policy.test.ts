import assert from 'node:assert/strict';
import test from 'node:test';
import {DRAWS_PER_SHEET, FREE_SHEETS, costsOne, drawBlock, isStale, quotaOf, titleInput, levelInput, methodInput, progressInput, sizeInput, toHang, toPost} from './policy';

test('AI 도안은 기본 열 장, 관리자가 더 주면 그만큼 는다', () => {
  assert.deepEqual(quotaOf(undefined), {limit: FREE_SHEETS, used: 0, left: FREE_SHEETS, triesLeft: FREE_SHEETS * DRAWS_PER_SHEET});
  assert.equal(FREE_SHEETS, 10);
  assert.deepEqual(quotaOf({used: 10, extra: 5, attempts: 12}), {limit: 15, used: 10, left: 5, triesLeft: 48});
  assert.equal(quotaOf({used: 99}).left, 0);
  assert.equal(quotaOf({used: -3, extra: Number.NaN} as never).left, FREE_SHEETS, '이상한 값은 0으로 본다');
});
test('빠른 색칠판은 세지 않고, 같은 AI 도안은 한 번만 센다', () => {
  assert.equal(costsOne({method: 'simple', charged: false}), false);
  assert.equal(costsOne({method: 'ai', charged: false}), true);
  assert.equal(costsOne({method: 'ai', charged: true}), false);
});
test('다 쓰면 AI 그리기를 막고, 이미 센 도안은 다시 그릴 수 있다', () => {
  const empty = quotaOf({used: 10, attempts: 12});
  assert.match(drawBlock({draws: 0, charged: false}, empty)!, /AI 도안 10개를 다 썼어요/);
  assert.equal(drawBlock({draws: 1, charged: true}, empty), null);
  assert.match(drawBlock({draws: DRAWS_PER_SHEET, charged: true}, quotaOf({}))!, /번까지/);
  assert.match(drawBlock({draws: 0, charged: false}, quotaOf({attempts: FREE_SHEETS * DRAWS_PER_SHEET}))!, /횟수/);
  for (const message of [drawBlock({draws: 0, charged: false}, empty)!]) assert.ok(!/원|결제|구매/.test(message), '값 이야기는 화면에 쓰지 않는다');
});
test('그리다 끊긴 도안을 알아본다', () => {
  const at = Date.parse('2027-01-02T00:00:00Z');
  assert.equal(isStale({status: 'drawing', drawingAt: '2027-01-02T00:00:00Z'}, at + 60_000), false);
  assert.equal(isStale({status: 'drawing', drawingAt: '2027-01-02T00:00:00Z'}, at + 6 * 60_000), true);
  assert.equal(isStale({status: 'ready', drawingAt: '2027-01-02T00:00:00Z'}, at + 6 * 60_000), false);
});
test('들어온 값을 가린다', () => {
  assert.equal(titleInput('  가을   나무 '), '가을 나무');
  for (const bad of ['', '   ', 'ㄱ'.repeat(31), 3]) assert.throws(() => titleInput(bad));
  assert.throws(() => levelInput('huge')); assert.throws(() => methodInput('magic'));
  assert.throws(() => sizeInput(16 * 1024 * 1024, 15 * 1024 * 1024)); assert.throws(() => sizeInput(1.5, 100));
  assert.equal(progressInput(140), 100); assert.equal(progressInput(-4), 0); assert.throws(() => progressInput('50'));
});
test('아직 안 걸린 그림과 다시 낸 그림만 건다', () => {
  const work = (id: string, more: object) => ({id, status: 'done' as const, image: 'a.jpg', imageId: 'i2', hung: null, posted: null, ...more});
  const list = [work('새로 낸', {}), work('걸린', {hung: {roomId: 'r', imageId: 'i2', sources: []}}), work('다시 낸', {hung: {roomId: 'r', imageId: 'i1', sources: []}}), work('다른 방', {hung: {roomId: 'q', imageId: 'i2', sources: []}}), work('칠하는 중', {status: 'drawing'}), work('그림 없음', {image: null})];
  assert.deepEqual(toHang(list as never[], 'r').map((row: {id: string}) => row.id), ['새로 낸', '다시 낸', '다른 방']);
  assert.deepEqual(toPost([work('새', {}), work('올림', {posted: {boardId: 'b', imageId: 'i2'}})] as never[], 'b').map((row: {id: string}) => row.id), ['새']);
});
