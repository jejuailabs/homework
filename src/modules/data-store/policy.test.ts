import test from 'node:test';
import assert from 'node:assert/strict';
import {copiesToSupabase, fromJson, readsFromSupabase, sameJson, splitPath, storeConfig, toJson} from './policy';

test('the switch is off unless a ready collection is set, and unknown modes read as off', () => {
  assert.deepEqual(storeConfig(undefined), {});
  assert.deepEqual(storeConfig({collections: {classes: {mode: 'all'}}}), {}, 'collections the code is not ready for are ignored');
  assert.deepEqual(storeConfig({collections: {toolPreferences: {mode: 'loud'}}}), {toolPreferences: {mode: 'off', teacherUids: []}});
  assert.deepEqual(storeConfig({collections: {toolPreferences: {mode: 'allowlist', teacherUids: ['t1', 3, '']}}}), {toolPreferences: {mode: 'allowlist', teacherUids: ['t1']}});
});

test('reads move in steps: admins, then the allowlist, then everyone; students and the kill switch stay on Firestore', () => {
  const config = (mode: string, teacherUids: string[] = []) => storeConfig({collections: {toolPreferences: {mode, teacherUids}}});
  assert.equal(readsFromSupabase(config('off'), 'toolPreferences', 'a', 'superadmin'), false);
  assert.equal(readsFromSupabase(config('admins'), 'toolPreferences', 'a', 'admin'), true);
  assert.equal(readsFromSupabase(config('admins'), 'toolPreferences', 't1', 'teacher'), false);
  assert.equal(readsFromSupabase(config('allowlist', ['t1']), 'toolPreferences', 't1', 'teacher'), true);
  assert.equal(readsFromSupabase(config('allowlist', ['t1']), 'toolPreferences', 't2', 'teacher'), false);
  assert.equal(readsFromSupabase(config('all'), 'toolPreferences', 't2', 'teacher'), true);
  assert.equal(readsFromSupabase(config('all'), 'toolPreferences', 't2', 'teacher', 'true'), false);
  assert.equal(readsFromSupabase(config('all'), 'classes', 't2', 'teacher'), false);
  assert.equal(copiesToSupabase(config('admins'), 'toolPreferences'), true, 'writes are copied as soon as anyone reads from Supabase');
  assert.equal(copiesToSupabase(config('off'), 'toolPreferences'), false);
  assert.equal(copiesToSupabase(config('all'), 'toolPreferences', 'true'), false);
});

test('document paths split like Firestore and odd paths are refused', () => {
  assert.deepEqual(splitPath('toolPreferences/u1'), {collection: 'toolPreferences', parent: '', id: 'u1'});
  assert.deepEqual(splitPath('classes/c1/students/s1'), {collection: 'students', parent: 'classes/c1', id: 's1'});
  assert.throws(() => splitPath('classes'));
  assert.throws(() => splitPath('classes//students/s1'));
});

test('timestamps survive the trip through JSON, and comparison ignores key order', () => {
  const when = new Date('2026-12-05T01:02:03.000Z');
  const stamp = {toDate: () => when};
  const json = toJson({a: 1, at: stamp, list: [stamp, 'x'], gone: undefined, nested: {b: null}});
  assert.deepEqual(json, {a: 1, at: {$ts: when.toISOString()}, list: [{$ts: when.toISOString()}, 'x'], nested: {b: null}});
  const back = fromJson(json, date => ({restored: date.toISOString()})) as Record<string, unknown>;
  assert.deepEqual(back.at, {restored: when.toISOString()});
  assert.equal(sameJson({a: 1, b: [1, {c: 2}]}, {b: [1, {c: 2}], a: 1}), true);
  assert.equal(sameJson({a: 1}, {a: 1, b: null}), false);
  assert.equal(sameJson([1, 2], [2, 1]), false);
});
