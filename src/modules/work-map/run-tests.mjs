// node src/modules/work-map/run-tests.mjs — conditions, what Berry is told, and that the mirror worker's tag rules match the app's.
// The search itself runs on a real database engine in workers/mirror/works.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as copy from '../../../workers/mirror/topic-tags.mjs';
function load(file, imports = {}) {
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText, module = {exports: {}};
  new Function('require', 'module', 'exports', code)(name => imports[name] ?? {}, module, module.exports);
  return module.exports;
}
const {conditionOf, summaryOf, fold, WorkMapInputError, SUMMARY_TITLES} = load('./policy.ts'), app = load('../../lib/exhibition-tags.ts');

test('a condition that is empty, misspelt or impossible is refused, never widened to everything', () => {
  for (const bad of [undefined, null, [], {}, {words: []}, {words: ['  ']}, {any: ['#']}, {word: ['수학']}, {words: '수학'}, {made: 'room'}, {kind: 'text'}, {hasText: 'yes'}, {from: '3월'}, {from: '2026-05-01', to: '2026-04-01'}, {students: [1.5]}, {words: Array(11).fill('가')}])
    assert.throws(() => conditionOf(bad), WorkMapInputError, JSON.stringify(bad));
  assert.deepEqual(conditionOf({words: ['#수 학', '수학'], hasText: false}), {words: ['수학'], any: [], from: '', to: '', students: [], hasText: false});
  assert.equal(fold('받아 쓰기'.normalize('NFD')), '받아쓰기');
});
test('Berry gets numbers and a few masked titles, the same size for ten works or ten thousand', () => {
  const works = n => ({total: n + 5, map: {complete: false, originals: n + 8, behind: 3}, works: Array.from({length: n}, (_, i) => ({key: 'k' + i, topic: 't' + i % 100, topicTitle: `김하늘의 수학 익힘 문제 풀이 모음 ${i % 100}`}))});
  const small = summaryOf(works(1000), t => t.replace('김하늘', '학생 01')), large = summaryOf(works(20000), t => t.replace('김하늘', '학생 01'));
  assert.equal(small.titles.length, SUMMARY_TITLES); assert.equal(small.moreTopics, 92); assert.equal(small.works, 1000); assert.equal(small.of, 1005); assert.equal(small.behind, 3); assert.equal(small.complete, false);
  assert.equal(JSON.stringify(large).includes('김하늘'), false); assert(JSON.stringify(large).length < 600); assert(JSON.stringify(large).length - JSON.stringify(small).length < 20);
});
test('the worker’s hashtag rules are the app’s rules', () => {
  const titles = ['수학 익힘 12쪽', '봄꽃을 그려요', '리코더 연주', '우리 마을 지도 만들기', '1학기 발표 모음', '받아쓰기', '가을 사과 고양이를', '#봄 꽃!', '', 'My Family Exhibition', '운동회에서 달리기하고', '날씨 관찰 일기'];
  for (const title of titles) for (const description of ['', '낙엽을 모아 만든 작품이에요']) for (const createdAt of ['2026-03-31T16:00:00Z', '2027-01-02T00:00:00Z', '']) for (const more of [{}, {grade: '4'}, {linkedAssignmentId: 'a'}, {tags: ['#직접', '직접', '수 학']}]) {
    const room = {title, description, createdAt, ...more};
    assert.deepEqual(copy.autoTags(room), app.autoTags(room)); assert.deepEqual(copy.effectiveTags(room), app.effectiveTags(room));
  }
});
