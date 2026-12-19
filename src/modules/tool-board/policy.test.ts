import test from 'node:test';
import assert from 'node:assert/strict';
import {LIMITS, STAGE, defaultBoard, freeSpot, parseBoard, place, widgetSize} from './policy';
import {toolCatalog, toolIds} from '@/lib/tool-catalog';

test('the starting board survives a save and only uses real tools', () => {
  const board = defaultBoard();
  assert.deepEqual(parseBoard(JSON.parse(JSON.stringify(board)), toolIds), board);
  for (const page of board.pages) for (const item of page.widgets) assert.ok(item.x + item.w <= STAGE, item.tool);
});
test('damaged, oversized or foreign saves are cleaned instead of breaking the screen', () => {
  assert.equal(parseBoard(null, toolIds), null);
  assert.equal(parseBoard({v: 2, pages: []}, toolIds), null);
  assert.equal(parseBoard({v: 1, pages: []}, toolIds), null);
  const many = Array.from({length: 40}, () => ({id: 'same', tool: 'timer', x: 9e9, y: -5, w: 1, h: 'x'}));
  const board = parseBoard({v: 1, active: 'nope', pages: [{id: 'a', name: 'x'.repeat(90), scene: 'evil', widgets: [{id: 'q', tool: 'not-a-tool'}, ...many], buddies: [{id: 'berry-blue', outfit: '../../x'}]}]}, toolIds)!;
  const page = board.pages[0];
  assert.equal(board.active, 'a'); assert.equal(page.name.length, 12); assert.equal(page.scene, 'canola'); assert.equal(page.widgets.length, LIMITS.widgets);
  assert.equal(new Set(page.widgets.map(item => item.id)).size, page.widgets.length, 'ids stay unique');
  for (const item of page.widgets) {assert.ok(item.x >= 0 && item.x + item.w <= STAGE); assert.equal(item.y, 0); assert.equal(item.w, LIMITS.minW); assert.equal(item.h, widgetSize('timer').h);}
  assert.equal(page.buddies[0].outfit, 'bare'); assert.equal(page.buddies.length, 2);
});
test('a widget never leaves the stage, however far it is dragged', () => {
  const item = {id: 'a', tool: 'timer', x: 5000, y: 5000, w: 9000, h: 20, z: 1}, placed = place(item, 900);
  assert.deepEqual([placed.x, placed.y, placed.w, placed.h], [0, 830, STAGE, LIMITS.minH]);
});
test('a new widget lands on empty space when there is any', () => {
  const taken = [{id: 'a', tool: 'timer', x: 0, y: 0, w: 800, h: 900, z: 1}], spot = freeSpot(taken, 400, 400, 900);
  assert.ok(spot.x >= 800);
});
test('every tool has a size that fits the stage', () => {for (const tool of toolCatalog) {const size = widgetSize(tool.id); assert.ok(size.w <= STAGE && size.w >= LIMITS.minW && size.h >= LIMITS.minH && size.base > 0, tool.id);}});
