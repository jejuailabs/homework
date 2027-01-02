import assert from 'node:assert/strict';
import test from 'node:test';
import {cutRegions, mapBytes, tidy, toMap, toPaper} from './cut';
import {flatten} from './flat';
import {compact, pack, unpack, validDrops} from './engine/drops';
import {WATER} from './engine/paints';
import {BOOKS, BOOK_PAGES, bookPage} from './book';

/** 흰 종이에 검은 선: 네 칸짜리 창문. `gap`만큼 가운데 선을 끊어 둔다. */
function window4(w: number, h: number, gap = 0) {
  const grey = new Uint8Array(w * h).fill(255), dot = (x: number, y: number) => {for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {const u = x + i, v = y + j; if (u >= 0 && u < w && v >= 0 && v < h) grey[v * w + u] = 0;}};
  for (let x = 0; x < w; x++) {dot(x, 2); dot(x, h - 3); if (Math.abs(x - w / 4) > gap) dot(x, h / 2);}
  for (let y = 0; y < h; y++) {dot(2, y); dot(w - 3, y); dot(w / 2, y);}
  return toPaper(grey);
}
const kinds = (label: Int32Array) => new Set(label).size;

test('선으로 막힌 데마다 한 칸이 되고, 조금 벌어진 선에서는 새지 않는다', async () => {
  const w = 300, h = 200;
  for (const gap of [0, 3]) {
    const label = await cutRegions(window4(w, h, gap), w, h), at = (x: number, y: number) => label[y * w + x];
    assert.equal(new Set([at(75, 50), at(225, 50), at(75, 150), at(225, 150)]).size, 4, `벌어진 틈 ${gap}`);
    assert.ok(label.every(id => id > 0), '칠할 수 없는 자리가 없다');
  }
});
test('빈 종이는 한 칸이다', async () => {assert.equal(kinds(await cutRegions(new Float32Array(120 * 80).fill(1), 120, 80)), 1);});
test('칸 지도는 줄였다가 그대로 되살아난다', () => {
  const ids = Uint16Array.from({length: 60 * 40}, (_, i) => 1 + Math.floor((i % 60) / 7) + 9 * Math.floor(i / 60 / 11)), bytes = mapBytes(ids, 60), back = new Uint16Array(ids.length);
  for (let i = 0; i < ids.length; i++) back[i] = (bytes[i] | bytes[ids.length + i] << 8) ^ (i >= 60 ? back[i - 60] : 0);
  assert.deepEqual(back, ids);
  const {count} = toMap(tidy(Int32Array.from(ids)), {w: 60, h: 40}, {w: 30, h: 20}); assert.ok(count >= 30);
});
test('색이 나뉜 사진은 색마다 칸이 되고, 같은 사진은 늘 같은 도안이다', async () => {
  const w = 192, h = 128, rgb = new Uint8Array(w * h * 3), colours = [[200, 60, 50], [60, 120, 200], [240, 210, 90], [70, 150, 80]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(colours[(x < w / 2 ? 0 : 1) + (y < h / 2 ? 0 : 2)], (y * w + x) * 3);
  const one = await flatten(rgb, w, h, 'normal'), two = await flatten(rgb, w, h, 'normal');
  assert.equal(one.w, w * 2); assert.equal(kinds(one.label), 4); assert.deepEqual(one.label, two.label);
  assert.ok(one.paper[(h / 2) * one.w + w] < .5, '색이 바뀌는 자리에 선이 있다'); assert.ok(one.paper[20 * one.w + 20] > .9, '칸 안은 비어 있다');
});
test('학생이 보낸 물감 자국만 받는다', () => {
  assert.equal(validDrops('', 'wide'), true); assert.equal(validDrops(pack([{paint: 2, x: 5, y: 700}], 'wide'), 'wide'), true);
  for (const bad of ['abc', 'zzzzz', '<img>', 5, null, '00000'.repeat(40_000)]) assert.equal(validDrops(bad as never, 'wide'), false, String(bad).slice(0, 12));
});
test('기본 도안은 이름과 번호가 겹치지 않는다', () => {
  assert.equal(new Set(BOOK_PAGES.map(page => page.id)).size, BOOK_PAGES.length); assert.equal(BOOKS.reduce((sum, book) => sum + book.pages.length, 0), BOOK_PAGES.length);
  assert.equal(bookPage('../../etc'), undefined); assert.ok(bookPage(BOOK_PAGES[0].id));
});
test('물감 자국은 적은 대로 되살아나고, 씻은 칸의 지난 자국은 버린다', () => {
  const drops = [{paint: 1, x: 3, y: 4}, {paint: 5, x: 1079, y: 719}, {paint: WATER, x: 3, y: 4}, {paint: 2, x: 3, y: 4}];
  assert.deepEqual(unpack(pack(drops, 'wide'), 'wide'), drops);
  assert.deepEqual(compact(drops, (x, y) => y * 2000 + x), [drops[1], drops[3]]);
});
