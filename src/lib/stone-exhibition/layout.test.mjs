import test from 'node:test';
import assert from 'node:assert/strict';
import {STONE_PAGE_SIZE, stoneSlots} from './layout.js';

// Clear plaster of each wall between the basalt piers (room.js builds them), the slide and the way out.
const CLEAR = [[[-2.42, 0], [.75, 5.88]], [[-4.06, 0], [.54, 4.14]], [[-5.65, 0], [2.47, 5.88]], [[-4.06, 0], [.54, 4.14]]];
const EDGE = .0375, CARD_W = .86, CARD_H = CARD_W * 236 / 760; // oak around the picture; the name card below it

test('a class of 30 hangs in one stone room', () => {
  assert.equal(STONE_PAGE_SIZE, 30);
  assert.equal(stoneSlots(30).length, 30);
});

test('no frame or name card touches its neighbour, a pier, the slide, the door, the light or the floor', () => {
  for (let count = 0; count <= STONE_PAGE_SIZE; count++) {
    const slots = stoneSlots(count);
    assert.equal(slots.length, count);
    const boxes = slots.map(({wall, x, y, maxWidth, maxHeight}) => {
      const half = Math.max(maxWidth / 2 + EDGE, CARD_W / 2);
      return {wall, l: x - half, r: x + half, t: y + maxHeight / 2 + EDGE, b: y - maxHeight / 2 - .075 - CARD_H};
    });
    boxes.forEach((a, i) => {
      assert.ok(CLEAR[a.wall].some(([from, to]) => a.l >= from && a.r <= to), `${count}: frame ${i + 1} leaves the clear plaster`);
      assert.ok(a.t < 3.36 && a.b > .45, `${count}: frame ${i + 1} meets the light or the bench`);
      for (const b of boxes.slice(i + 1)) assert.ok(a.wall !== b.wall || a.r + .02 <= b.l || b.r + .02 <= a.l || a.t + .02 <= b.b || b.t + .02 <= a.b, `${count}: overlap at ${i + 1}`);
    });
  }
});

test('up to 24 works hang in one row at eye level; more only pair up on the side walls, left and right alike', () => {
  const row = stoneSlots(24), key = slot => `${slot.wall}:${slot.x.toFixed(4)}`;
  assert.ok(row.every(slot => slot.y === 1.8 && slot.maxHeight === 1.24));
  assert.deepEqual([0, 1, 2, 3].map(wall => row.filter(slot => slot.wall === wall).length), [6, 6, 6, 6]);
  const widths = new Map(row.map(slot => [key(slot), slot.maxWidth]));
  for (let count = 25; count <= 30; count++) {
    const slots = stoneSlots(count), upper = slots.filter(slot => slot.y > 1.8);
    assert.equal(upper.length, count - 24);
    assert.ok(slots.every(slot => widths.get(key(slot)) === slot.maxWidth), `${count}: a frame moved or shrank`);
    const left = upper.filter(slot => slot.wall === 1).length, right = upper.filter(slot => slot.wall === 3).length;
    assert.ok(left + right === upper.length && left - right <= 1 && left >= right);
  }
});
