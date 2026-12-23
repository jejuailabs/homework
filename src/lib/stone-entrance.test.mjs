import assert from 'node:assert/strict';
import test from 'node:test';
import {EAVE, entranceDepth, FACADE, PHOTO, placePixel} from './stone-exhibition/entrance-depth.js';
import {splitTitle} from './stone-exhibition/lettering.js';

test('stone entrance: every part of the photograph has a sensible distance', () => {
  for (let y = -240; y <= PHOTO.height + 480; y += 40) for (let x = -1500; x <= PHOTO.width + 1500; x += 50) {
    const depth = entranceDepth(x, y);
    assert.ok(depth > .8 && depth <= 60, `${x},${y}: ${depth}`);
  }
  assert.equal(entranceDepth(1920, 1100), FACADE);          // glass door
  assert.equal(entranceDepth(936, 1052), FACADE);           // plaster that carries the name
  assert.ok(Math.abs(entranceDepth(1920, 765) - EAVE) < .5); // roof edge
  assert.equal(entranceDepth(1920, 300), 60);               // sky
  assert.ok(Math.abs(placePixel(1920, 1700, entranceDepth(1920, 1700))[1]) < 1e-9); // the path lies on the ground
  assert.ok(entranceDepth(200, 1500) < 6 && entranceDepth(3700, 1500) < 6);         // near ends of the 돌담
});

test('stone entrance: long exhibition titles break into two balanced lines', () => {
  assert.deepEqual(splitTitle('돌담 전시실 테스트', 11), ['돌담 전시실 테스트']);
  assert.deepEqual(splitTitle('우리 가족과 함께한 여름 바다 이야기 그림 전시회', 11), ['우리 가족과 함께한 여름', '바다 이야기 그림 전시회']);
  assert.deepEqual(splitTitle('띄어쓰기없는아주긴전시회제목', 11), ['띄어쓰기없는아주긴전시회제목']);
});
