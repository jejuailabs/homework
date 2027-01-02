import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_HALL, HALL_KINDS, hallFamily, hallOf, isHallId, latestHall, summarizeHalls} from './exhibition-halls';

const room = (id: string, theme: string | undefined, createdAt: string) => ({id, theme, createdAt, title: id}) as never;

test('space/ocean themes are their own halls; all classic colours share 포근한 미술실', () => {
  assert.equal(hallOf('cozy'), 'cozy');
  assert.equal(hallOf('forest'), 'cozy');
  assert.equal(hallOf('sky'), 'cozy');
  assert.equal(hallOf('ocean'), 'cozy');
  assert.equal(hallOf('saturn'), 'saturn');
  assert.equal(hallOf('moon'), 'moon');
  assert.equal(hallOf('lagoon'), 'lagoon');
  assert.equal(hallOf('stone'), 'stone');
  for (const look of ['wall-classic', 'wall-white', 'wall-hanok', 'wall-dark', 'wall-dolsum'] as const) {assert.equal(hallOf(look), 'stone'); assert.equal(isHallId(look), false);}
  assert.equal(hallOf(undefined), 'cozy');
  assert.equal(hallOf('mystery' as never), 'cozy');
});

test('halls group rooms newest first, keep saved empty halls, and mark the newest hall', () => {
  const halls = summarizeHalls([room('a', 'cozy', '2026-11-01'), room('b', 'moon', '2026-11-05'), room('c', 'forest', '2026-11-03')], ['saturn']);
  assert.deepEqual(halls.map(hall => [hall.kind, hall.count, hall.rooms.map(item => item.id)]), [['cozy', 2, ['c', 'a']], ['moon', 1, ['b']], ['saturn', 0, []]]);
  assert.equal(latestHall(halls), 'moon');
  const empty = summarizeHalls([], ['saturn']);
  assert.deepEqual(empty.map(hall => [hall.kind, hall.count, hall.saved]), [['saturn', 0, true]]);
  assert.equal(latestHall(empty), null);
});

test('new exhibitions open in 돌담 너머 미술관, listed first; rooms saved without a theme stay where they were', () => {
  assert.equal(DEFAULT_HALL, 'stone');
  assert.equal(HALL_KINDS[0], 'stone');
  assert.equal(hallFamily('stone'), 'stone');
  assert.ok(isHallId('stone'));
  const halls = summarizeHalls([room('old', undefined, '2026-11-01'), room('new', 'stone', '2026-12-23')]);
  assert.deepEqual(halls.map(hall => [hall.kind, hall.rooms.map(item => item.id)]), [['stone', ['new']], ['cozy', ['old']]]);
});
