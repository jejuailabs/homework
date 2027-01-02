import assert from 'node:assert/strict';
import test from 'node:test';
import {CLASS_APPS, DESK_TOOLS, findApps} from './catalog';

test('앱은 한 번씩만 나오고 주소가 있다', () => {
  const all = [...CLASS_APPS, ...DESK_TOOLS];
  assert.equal(new Set(all.map(app => app.id)).size, all.length); assert.equal(new Set(all.map(app => app.href)).size, all.length);
  assert.ok(all.every(app => app.href.startsWith('/teacher/'))); assert.ok(CLASS_APPS.every(app => !app.student || app.student.startsWith('/student/')), '공유하기는 학생 주소로 간다');
});
test('카드에 들어갈 만큼 짧다', () => {for (const app of CLASS_APPS) {assert.ok([...app.name].length <= 9, app.name); assert.ok(app.what && [...app.what].length <= 16, app.what);}});
test('이름이 아니어도 하는 일로 찾는다', () => {
  assert.deepEqual(findApps(CLASS_APPS, '색칠').map(app => app.id), ['coloring']);
  assert.ok(findApps(CLASS_APPS, '쪽지').some(app => app.id === 'rolling-paper')); assert.ok(findApps(DESK_TOOLS, '생기부').some(app => app.id === 'pyeongeo'));
  assert.equal(findApps(CLASS_APPS, '').length, CLASS_APPS.length); assert.equal(findApps(CLASS_APPS, '없는앱이름').length, 0);
});
