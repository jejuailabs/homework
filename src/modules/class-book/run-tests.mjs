// node src/modules/class-book/run-tests.mjs — rules, page plan, drawn pages, and what this module may write.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {planPages, splitText, pageWorks} from './print/layout.mjs';
import {RENDERERS, coverHtml, pagesHtml, previewHtml} from './print/book-html.mjs';
import {sampleCover} from './print/sample-cover.mjs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const compile = path => ts.transpileModule(read(path), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const types = url(compile('./types.ts')), {TEMPLATES} = await import(types);
const policy = url(compile('./policy.ts').replace("'./types'", JSON.stringify(types)));
await import(url(compile('./policy.test.ts').replace("'./policy'", JSON.stringify(policy))));

let n = 0;
const works = count => Array.from({length: count}, () => ({id: 'w' + n++, title: '<b>집</b>', date: '2026-04-01', room: '봄', text: '', maker: '', wide: n % 2 === 0, src: 'x'}));
const book = (kind, counts, extra = {}) => ({kind, template: 'gallery', title: '한 "해"', className: '4-2', year: '2026', period: 'p', teacher: '선생님', letter: '', closing: '', sections: counts.map((c, i) => ({name: '아이' + i, number: i + 1, works: works(c)})), ...extra});
test('every work appears once, contents point at the right page, page count is even', () => {
  for (const counts of [[1], [4, 5, 9], Array.from({length: 30}, (_, i) => i % 7 + 1)]) {
    const b = book('class', counts, {letter: '여는 글', closing: '맺음'}), pages = planPages(b);
    assert.equal(pages.length % 2, 0);
    assert.deepEqual(pages.map(p => p.no), pages.map((_, i) => i + 1));
    assert.deepEqual(pages.filter(p => p.type === 'works').flatMap(p => p.works.map(w => w.id)), b.sections.flatMap(s => s.works.map(w => w.id)));
    for (const row of pages.filter(p => p.type === 'contents').flatMap(p => p.rows)) {assert.equal(pages[row.page - 1].type, 'opener'); assert.equal(pages[row.page - 1].section, row.section);}
    assert.equal(pages.at(-1).type, 'end');
  }
});
test('works without a child close the book without an opener, and stay in the contents', () => {
  const b = book('class', [2]); b.sections.push({name: '함께 만든 작품', number: 0, shared: true, works: works(5)});
  const pages = planPages(b), row = pages.find(p => p.type === 'contents').rows[1];
  assert.equal(pages.filter(p => p.type === 'opener').length, 1); assert.equal(pages[row.page - 1].type, 'works'); assert.equal(pages[row.page - 1].section.shared, true);
});
test('one child’s book: two works a page, first and latest compared, empty messages left out', () => {
  const types = planPages(book('student', [5])).map(p => p.type);
  assert.deepEqual(types.filter(t => t !== 'blank'), ['title', 'works', 'works', 'works', 'compare', 'end']);
  assert.equal(planPages(book('student', [3])).some(p => p.type === 'compare'), false);
  assert.equal(planPages(book('student', [3], {closing: '안녕'})).some(p => p.type === 'closing'), true);
});
test('a long message goes on to the next page and loses nothing', () => {
  const text = Array.from({length: 40}, (_, i) => `${i}번째 줄입니다.`).join('\n') + '\n' + '가나다라 '.repeat(200), parts = splitText(text);
  assert.ok(parts.length > 2);
  assert.equal(parts.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
});
test('drawn pages escape text, carry their number, and keep the binding side free in print', () => {
  const b = book('class', [5, 2], {title: '<script>x</script>'}), pages = planPages(b), image = w => 'file:///' + w.id;
  const print = pagesHtml(b, pages, {format: 'print', image, fonts: ''}), ebook = pagesHtml(b, pages, {format: 'ebook', image, fonts: '', cover: true});
  assert.equal(print.includes('<script>'), false); assert.equal(print.includes('<b>집</b>'), false);
  assert.equal(print.match(/<section /g).length, pages.length); assert.equal(ebook.match(/<section /g).length, pages.length + 1);
  assert.match(print, /216mm 303mm/); assert.match(print, /\.odd>\.trim\{left:6mm\}\.even>\.trim\{left:0mm\}/); assert.match(ebook, /210mm 297mm/);
  assert.equal(coverHtml(b, {spine: 20, image, fonts: ''}).width, 446);
  const preview = previewHtml(b, image);
  assert.match(preview, /__ZOOM__/); assert.match(preview, /fonts\.googleapis\.com/); assert.equal(preview.includes('<script>'), false);
  assert.ok(pages.flatMap(pageWorks).every(w => w.id));
});
test('every design on the screen can draw every kind of page, with names and titles escaped', () => {
  assert.deepEqual(TEMPLATES.map(t => t.id).sort(), Object.keys(RENDERERS).sort());
  const works = Array.from({length: 11}, (_, i) => ({id: 'w' + i, title: '<b>집</b>', date: '2026-04-01', room: '봄', text: i % 2 ? '<script>' : '', maker: '', wide: i % 3 > 0}));
  for (const {id} of TEMPLATES) for (const kind of ['class', 'student']) {
    const book = {kind, template: id, title: '<i>제목</i>', className: '1반', year: '2026', period: '2026', teacher: '&선생님', letter: '여는 글', closing: '맺음말', sections: [{name: '<u>이름</u>', number: 1, works}, ...(kind === 'class' ? [{name: '함께', number: 0, shared: true, works: works.slice(0, 3)}] : [])]};
    const pages = planPages(book), html = pagesHtml(book, pages, {format: 'print', image: w => `/${w.id}.jpg`, fonts: '', cover: true}) + coverHtml(book, {spine: 8, image: () => '/c.jpg', fonts: ''}).html;
    assert.doesNotMatch(html, /<script>|<b>집|<i>제목|<u>이름|undefined|NaN|\[object/, `${id} ${kind}`);
    for (const w of works) assert.ok(html.includes(`/${w.id}.jpg`), `${id} ${kind} shows ${w.id}`);
    assert.doesNotMatch(sampleCover(id, kind, '<b>집</b>', '2026', '제목'), /<b>집|undefined|NaN/);
    assert.equal(html.match(/<section /g).length, pages.length + 1);
  }
});
test('isolation: exhibitions are only read; everything written is classBooks/* and class-artbooks/books/*', () => {
  const server = read('./server.ts');
  assert.deepEqual([...server.matchAll(/collection\('([^']+)'\)/g)].map(m => m[1]).sort(), ['classBooks', 'exhibitions']);
  assert.match(server, /const folder = \(uid: string, job: string\) => `class-artbooks\/books\//);
  assert.equal(/collection\('exhibitions'\)[^;]*\.(set|update|delete|create)\(/.test(server), false);
  assert.deepEqual([...server.matchAll(/(\w+)\(\)(?:\.file\([^;]*?\))?\.(save|deleteFiles)\(/g)].map(m => m[1]), ['classBookBucket', 'classBookBucket']);
});
