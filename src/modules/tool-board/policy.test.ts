import test from 'node:test';
import assert from 'node:assert/strict';
import {BOARD_TOOLS, LIMITS, SET_LIMIT, STAGE, TOOL_SETS, arrange, defaultBoard, freeSpot, newPage, openSet, parseBoard, place, readSet, setLink, widgetSize} from './policy';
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
test('ready-made sets use real board tools and lie side by side on any screen', () => {
  for (const tool of BOARD_TOOLS) assert.ok(toolIds.includes(tool), tool);
  for (const set of TOOL_SETS) for (const tool of set.tools) assert.ok((BOARD_TOOLS as readonly string[]).includes(tool), tool);
  for (const height of [700, 900, 1200, 1700]) for (let count = 1; count <= SET_LIMIT; count++) {
    const {boxes} = arrange(BOARD_TOOLS.slice(0, count), height);
    assert.equal(boxes.length, count);
    boxes.forEach((a, i) => {assert.ok(a.x >= 0 && a.x + a.w <= STAGE); boxes.slice(i + 1).forEach(b => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${count} at ${height}`));});
  }
});
test('a showcase link opens its tools once and never removes anything', () => {
  const link = new URL(setLink(TOOL_SETS[0]), 'https://x.kr'), set = readSet(link.searchParams, toolIds)!;
  assert.deepEqual(set, {name: TOOL_SETS[0].name, scene: TOOL_SETS[0].scene, tools: TOOL_SETS[0].tools});
  assert.equal(readSet(new URLSearchParams('open=evil,<b>'), toolIds), null);
  assert.equal(readSet(new URLSearchParams('open=timer,timer&scene=evil'), toolIds)!.scene, 'canola');
  const start = defaultBoard(), first = openSet(start, set, 900);
  assert.equal(first.how, 'new'); assert.equal(first.board.pages.length, 4); assert.deepEqual(first.board.pages.slice(0, 3), start.pages);
  assert.equal(openSet(first.board, set, 900).how, 'same', 'the same set twice stays one page');
  const more = openSet(first.board, {...set, tools: ['timer', 'dice']}, 900), page = more.board.pages.find(item => item.id === more.board.active)!;
  assert.equal(more.how, 'added'); assert.equal(page.widgets.length, set.tools.length + 1);
  const packed = {...start, pages: Array.from({length: LIMITS.pages}, (_, i) => newPage(`p${i}`))}; packed.active = packed.pages[2].id;
  const out = openSet(packed, set, 900); assert.equal(out.board.pages.length, LIMITS.pages); assert.equal(out.board.active, packed.pages[2].id); assert.equal(out.board.pages[2].widgets.length, set.tools.length);
  assert.deepEqual(parseBoard(JSON.parse(JSON.stringify(first.board)), toolIds), first.board, 'what comes out can be saved');
});
