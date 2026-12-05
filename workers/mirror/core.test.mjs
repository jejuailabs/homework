import test from 'node:test';
import assert from 'node:assert/strict';
import {splitPath, skipped, toJson} from './core.mjs';

test('paths split into collection, parent and id', () => {
  assert.deepEqual(splitPath('classes/c1/students/s1'), {collection: 'students', parent: 'classes/c1', id: 's1'});
  assert.deepEqual(splitPath('assignments/a1'), {collection: 'assignments', parent: '', id: 'a1'});
  assert.throws(() => splitPath('classes'));
});

test('login secrets and their children are never copied', () => {
  assert.equal(skipped('berryTokens/x'), true);
  assert.equal(skipped('playRooms/r/secrets/s'), true);
  assert.equal(skipped('classes/c1/students/s1'), false);
});

test('Firestore values become plain JSON', () => {
  const ts = {toDate: () => new Date('2026-01-02T03:04:05.000Z')};
  assert.deepEqual(toJson({at: ts, list: [ts], skip: undefined, geo: {latitude: 1, longitude: 2}}), {at: {$ts: '2026-01-02T03:04:05.000Z'}, list: [{$ts: '2026-01-02T03:04:05.000Z'}], geo: {$geo: [1, 2]}});
});
