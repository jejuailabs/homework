import test from 'node:test';
import assert from 'node:assert/strict';
import {LEVELS, STAGES, keyholeAt, keyholeStart, shuffled, tileOrder} from './policy';

test('every tile opens exactly once, far from the face first', () => {
  for (const {cols} of Object.values(LEVELS)) {
    const face = {x: .5, y: .42}, order = tileOrder(face, cols);
    assert.deepEqual([...order].sort((a, b) => a - b), Array.from({length: cols * cols}, (_, k) => k));
    const far = (k: number) => Math.hypot((k % cols + .5) / cols - face.x, (Math.floor(k / cols) + .5) / cols - face.y);
    // The tiles still shut before the answer include the one on the face.
    const nearest = order.reduce((best, k) => far(k) < far(best) ? k : best, order[0]);
    assert.ok(order.indexOf(nearest) >= order.length - 5, `face tile opens late (${cols}x${cols})`);
  }
});
test('each stage shows more, and the last stage still hides part of the face', () => {
  for (const level of Object.values(LEVELS)) {
    assert.equal(level.tiles.length, STAGES); assert.equal(level.keyhole.length, STAGES);
    for (let i = 1; i < STAGES; i++) {assert.ok(level.tiles[i] > level.tiles[i - 1]); assert.ok(level.keyhole[i] >= level.keyhole[i - 1]);}
    assert.ok(level.tiles[STAGES - 1] < level.cols * level.cols);
  }
});
test('the keyhole starts beside the face and ends on it', () => {
  const face = {x: .5, y: .42};
  for (let run = 0; run < 50; run++) {
    const start = keyholeStart(face), first = keyholeAt(face, start, 'ultra', 1, false), last = keyholeAt(face, start, 'ultra', STAGES, false);
    assert.ok(first.x >= .04 && first.x <= .96 && first.y >= .04 && first.y <= .96);
    assert.ok(Math.hypot(start.x, start.y) > .05);
    assert.deepEqual(last, face);
  }
  assert.deepEqual([...shuffled([1, 2, 3, 4])].sort(), [1, 2, 3, 4]);
});
