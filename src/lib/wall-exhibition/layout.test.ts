import test from 'node:test';
import assert from 'node:assert/strict';
import {FRAME_EDGE, LAMP_SPACE, NAME_SPACE, WALL_CAPACITY, hangWorks, wallPages} from './layout';

const W = 1200, H = 480;
const mixes = [[4 / 3], [3 / 4], [4 / 3, 3 / 4, 1], [undefined, 9, .05, 16 / 9]];

test('every count up to 30 hangs whole, inside the wall and without touching', () => {
  for (const mix of mixes) for (const [w, h] of [[W, H], [500, 700]]) for (let count = 1; count <= WALL_CAPACITY; count++) {
    const hung = hangWorks(Array.from({length: count}, (_, index) => mix[index % mix.length]), w, h);
    assert.deepEqual(hung.map(item => item.index), Array.from({length: count}, (_, index) => index));
    const boxes = hung.map(item => ({l: item.x, r: item.x + item.width, t: item.y - LAMP_SPACE * item.height, b: item.y + item.height * (1 + NAME_SPACE)}));
    boxes.forEach((a, i) => {
      assert.ok(a.l >= -.01 && a.t >= -.01 && a.r <= w + .01 && a.b <= h + .01, `${count}: outside the wall`);
      for (const b of boxes.slice(i + 1)) assert.ok(a.r <= b.l || b.r <= a.l || a.b <= b.t + .01 || b.b <= a.t + .01, `${count}: overlap`);
    });
  }
});

test('the picture keeps its own shape inside the frame', () => {
  const [tall] = hangWorks([3 / 4], W, H), edge = tall.height * FRAME_EDGE * 2;
  assert.ok(Math.abs((tall.width - edge) / (tall.height - edge) - 3 / 4) < 1e-6);
});

test('fewer works hang larger, and a class of 30 stays readable on a desktop wall', () => {
  const size = (count: number) => hangWorks(Array(count).fill(4 / 3), W, H)[0].height;
  assert.ok(size(3) > size(12) && size(12) > size(30));
  // Four rows of eight: as large as 25 works were.
  assert.ok(size(30) >= 85, `${size(30)}`);
});

test('a class of 30 shares one wall, 31 fill two even walls; an empty room still has one', () => {
  assert.deepEqual(wallPages(30), [{start: 0, end: 30}]);
  assert.deepEqual(wallPages(31), [{start: 0, end: 16}, {start: 16, end: 31}]);
  assert.deepEqual(wallPages(0), [{start: 0, end: 0}]);
  const pages = wallPages(300);
  assert.equal(pages.length, 10);
  assert.ok(pages.every(page => page.end - page.start === 30));
  assert.deepEqual(hangWorks([], W, H), []);
});
