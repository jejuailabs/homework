import assert from 'node:assert/strict';
import {clear, corridorLayout, courtyardLayout, route} from './layout.js';

for (const [name, plan] of [['courtyard', courtyardLayout], ['corridor', corridorLayout]]) for (const count of [0, 1, 2, 3, 7, 8, 9, 18, 19, 20, 21, 30, 37, 50]) {
  const made = plan(count), label = `${name} ${count}`;
  assert.equal(made.slots.length, count, `${label}: every room has a place`);
  assert.ok(clear(made, made.spawn.x, made.spawn.z), `${label}: the visitor starts on free floor`);
  made.slots.forEach((slot, i) => {
    assert.ok(clear(made, slot.stand.x, slot.stand.z), `${label}: room ${i} can be looked at`);
    assert.ok(route(made, [made.spawn.x, made.spawn.z], [slot.stand.x, slot.stand.z]), `${label}: room ${i} can be reached`);
    assert.ok(slot.y + slot.h / 2 < made.height && slot.y - slot.h / 2 > .3, `${label}: room ${i} hangs on the wall`);
    made.slots.slice(i + 1).forEach((other, j) => {
      if (other.wall !== slot.wall) return;
      const along = Math.hypot(other.x - slot.x, other.z - slot.z);
      assert.ok(along > slot.w + .05 || Math.abs(other.y - slot.y) > slot.h + .04, `${label}: ${i} and ${i + 1 + j} do not overlap`);
    });
  });
}
const plan = courtyardLayout(50);
assert.equal(clear(plan, 0, 0), false, 'the garden is behind glass');
assert.ok(route(plan, [0, plan.D / 2 - 1], [0, -plan.D / 2 + 1]).length > 1, 'the way to the far wall goes round the garden');
// Frames of different walls keep clear of each other at the corners.
for (const count of [30, 50]) {const p = courtyardLayout(count); p.slots.forEach(a => p.slots.forEach(b => {if (a.wall < b.wall && a.y === b.y) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1, 'corner');}));}
console.log('Stone hall layout tests passed', plan.W.toFixed(1), plan.D.toFixed(1), corridorLayout(50).D);
