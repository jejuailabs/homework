// node src/modules/class-book/run-pick-tests.mjs — choosing what goes in, and pictures added for the book alone, on an in-memory store.
import fs from 'node:fs';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import sharp from 'sharp';
import * as layout from './print/layout.mjs';
import * as html from './print/book-html.mjs';

function load(file, imports = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true}}).outputText, module = {exports: {}};
  new Function('require', 'module', 'exports', compiled)(name => imports[name] ?? {}, module, module.exports);
  return module.exports;
}
const types = load('./types.ts'), policy = load('./policy.ts', {'./types': types}), serverPolicy = load('../../lib/server/policy.ts', {'../assignment-submission': load('../../lib/assignment-submission.ts')});
const exhibitionPolicy = load('../../lib/server/exhibition-policy.ts', {'./policy': serverPolicy}), metadata = load('../../lib/exhibition-metadata.ts'), artbookTypes = load('../class-artbook/types.ts'), artbookPolicy = load('../class-artbook/policy.ts', {'./types': artbookTypes});

function fixture() {
  const art = (title, studentId, more = {}) => ({status: 'approved', title, studentId, studentName: '옛 이름', displayPath: `exhibition-assets/r/${title}/display.webp`, thumbnailPath: `exhibition-assets/r/${title}/thumb.webp`, artworkDate: '2026-05-01', createdAt: '2026-05-01T00:00:00Z', description: '', width: 4, height: 3, ...more});
  const homework = (assignmentId, s) => ({source: {kind: 'assignment', assignmentId, submissionId: `${assignmentId}_${s}`}});
  const data = new Map(Object.entries({
    'classes/c1/students/s1': {name: '하늘', number: 1}, 'classes/c1/students/s2': {name: '바다', number: 2}, 'classes/c1/students/s9': {name: '전학', number: 9, disabled: true},
    'exhibitions/r1': {ownerUid: 't1', classId: 'c1', status: 'open', title: '1학기 숙제방'}, 'exhibitions/r2': {ownerUid: 't1', classId: 'c1', status: 'closed', title: '봄 전시'}, 'exhibitions/r3': {ownerUid: 't1', classId: 'c1', status: 'draft', title: '준비 중'}, 'exhibitions/x1': {ownerUid: 't2', classId: 'c1', status: 'open', title: '남의 방'},
    'assignments/math': {title: '수학 익힘 12쪽'}, 'assignments/poem': {title: '시 쓰기'},
    'exhibitions/r1/artworks/m1': art('m1', 's1', homework('math', 's1')), 'exhibitions/r1/artworks/m2': art('m2', 's2', homework('math', 's2')), 'exhibitions/r1/artworks/p1': art('나의 시', 's1', {...homework('poem', 's1'), description: '봄이 왔다'}),
    'exhibitions/r2/artworks/v1': art('춤', 's2', {mediaType: 'video', videoPath: 'v/1.mp4'}), 'exhibitions/r2/artworks/g1': art('벽화', ''), 'exhibitions/r2/artworks/w1': art('대기', 's1', {status: 'pending'}), 'exhibitions/r2/artworks/z1': art('떠난 아이', 's9'),
    'exhibitions/r3/artworks/d1': art('초안', 's1'), 'exhibitions/x1/artworks/o1': art('남의 것', 's1'), 'exhibitionStorage/t1': {usedBytes: 100, reservedBytes: 5},
  }).map(([k, v]) => [k, structuredClone(v)]));
  const files = new Map();
  const ref = path => ({path, id: path.split('/').at(-1), get: async () => snap(path), set: async v => {data.set(path, structuredClone(v));}, create: async v => {assert.equal(data.has(path), false); data.set(path, structuredClone(v));}, delete: async () => {data.delete(path);}, collection: name => collection(path + '/' + name)});
  const snap = path => ({id: path.split('/').at(-1), ref: ref(path), exists: data.has(path), data: () => data.has(path) ? structuredClone(data.get(path)) : undefined});
  const collection = (path, filters = []) => {const q = {doc: name => ref(path + '/' + name), where: (k, _op, v) => collection(path, [...filters, [k, v]]), limit: () => q, select: () => q, get: async () => {const docs = [...data.keys()].filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(snap).filter(d => filters.every(([k, v]) => d.data()[k] === v)); return {docs, size: docs.length};}}; return q;};
  const db = {doc: ref, collection, getAll: async (...refs) => refs.map(r => snap(r.path)), runTransaction: async run => {const writes = [], result = await run({get: async r => {assert.equal(writes.length, 0); return snap(r.path);}, set: (r, v) => writes.push(() => data.set(r.path, v)), update: (r, v) => writes.push(() => data.set(r.path, {...data.get(r.path), ...v})), delete: r => writes.push(() => data.delete(r.path))}); writes.forEach(w => w()); return result;}};
  const bucket = {file: path => ({download: async () => {if (!files.has(path)) throw new Error('missing'); return [files.get(path)];}, save: async v => {files.set(path, v);}, delete: async () => {files.delete(path);}})};
  const signed = {stableReadUrl: async p => 'signed:' + p}, admin = {db: () => db, bucket: () => bucket}, asked = [];
  const source = load('../class-artbook/source.ts', {'node:crypto': crypto, '@/lib/server/admin': admin, '@/lib/server/policy': serverPolicy, '@/lib/server/signed-urls': signed, '@/lib/exhibition-metadata': metadata, '@/lib/video-storage': {isR2Path: () => false}, './access': {}, './policy': artbookPolicy, './types': artbookTypes});
  const added = load('./added.ts', {'node:crypto': crypto, sharp: {default: sharp, __esModule: true}, '@/lib/server/admin': admin, '@/lib/server/exhibition-policy': exhibitionPolicy, '@/lib/server/policy': serverPolicy, '@/lib/server/teacher-storage': {assertTeacherStorage: async (uid, bytes) => {asked.push([uid, bytes]);}}, '@/lib/server/upload-transfer': {createUploadTransfer: async path => ({uploadUrl: 'put:' + path, uploadHeaders: {}})}, '@/lib/exhibition-metadata': metadata, '@/lib/storage-cache': {FILE_CACHE_CONTROL: 'x'}, './policy': policy});
  const drawer = load('./drawer.ts', {'@/lib/server/admin': admin, '@/lib/server/policy': serverPolicy, './policy': policy}), map = {works: null}, tagging = load('../../lib/exhibition-tags.ts', {'./exhibition-halls': {hallOf: () => ''}});
  const server = load('./server.ts', {'@/lib/exhibition-tags': tagging, '../work-map/server': {listClassWorks: async () => map.works}, './drawer': drawer, '@/lib/server/admin': admin, '@/lib/server/policy': serverPolicy, '@/lib/server/signed-urls': signed, '../class-artbook/source': source, './added': added, './print/layout.mjs': layout, './print/book-html.mjs': html, './policy': policy});
  return {data, files, asked, added, server, drawer, map, host: {ctx: {uid: 't1', role: 'teacher'}, classId: 'c1', className: '2반'}, other: {ctx: {uid: 't2', role: 'teacher'}, classId: 'c1', className: '2반'}};
}
const input = {kind: 'class', studentId: '', template: 'gallery', from: '2026-03-01', to: '2027-02-28', title: '우리 책', teacher: '', letter: '', closing: '', formats: ['ebook']}, none = {topics: [], works: []};
const status = code => e => e.status === code;
const picture = () => sharp({create: {width: 60, height: 40, channels: 3, background: '#c33'}}).jpeg().toBuffer();
async function add(f, files = 1, more = {}) {
  const bytes = await picture(), {slots} = await f.added.addFiles(f.host, {topicId: 'top1', title: '운동회', date: '2026-10-05', files: Array.from({length: files}, () => ({type: 'image/jpeg', size: bytes.length, studentId: 's2', ...more}))}, 'https://x');
  for (const s of slots) f.files.set(s.uploadUrl.slice(4), bytes);
  return slots;
}

test('each homework and each room is one title, with what kind of works it holds and where they came from', async () => {
  const f = fixture(), {topics, skip} = await f.server.topicList(f.host), by = Object.fromEntries(topics.map(t => [t.key, t]));
  assert.deepEqual(Object.keys(by).sort(), ['r1~math', 'r1~poem', 'r2']); assert.deepEqual(skip, none);
  assert.equal(by['r1~math'].title, '수학 익힘 12쪽'); assert.equal(by['r1~math'].made, 'homework'); assert.equal(by['r1~math'].works[0].who, '하늘'); assert.equal(by['r1~poem'].works[0].text, true);
  assert.equal(by.r2.made, 'exhibition'); assert.deepEqual(by.r2.works.map(w => [w.title, !!w.video]).sort(), [['벽화', false], ['춤', true]]);
  assert.equal(JSON.stringify(topics).includes('exhibition-assets'), false);
});
test('only what stays ticked goes in; a title left out also keeps out what is handed in later', async () => {
  const f = fixture(); assert.equal((await f.server.preview(f.host, input)).works, 5);
  const skip = {topics: ['r1~math'], works: ['r2:v1']}; assert.equal((await f.server.preview(f.host, {...input, skip})).works, 2);
  f.data.set('exhibitions/r1/artworks/m3', {...f.data.get('exhibitions/r1/artworks/m1'), studentId: 's2'}); assert.equal((await f.server.preview(f.host, {...input, skip})).works, 2);
  await assert.rejects(f.server.preview(f.host, {...input, skip: {topics: ['r1~math', 'r1~poem', 'r2'], works: []}}), /고른 작품이 없어요/);
  assert.equal((await f.server.preview(f.host, {...input, kind: 'student', studentId: 's1', skip})).works, 1);
  for (const bad of [{topics: ['../x'], works: []}, {topics: [], works: ['a']}, {topics: 'r1', works: []}]) await assert.rejects(f.server.preview(f.host, {...input, skip: bad}), policy.BookInputError);
});
test('choices are kept for the class and come back; another teacher does not see them', async () => {
  const f = fixture(), skip = {topics: ['r1~math'], works: ['r2:v1']}; await f.server.savePicks(f.host, skip);
  const list = await f.server.topicList(f.host); assert.deepEqual(list.skip, skip); assert.deepEqual((await f.server.topicList(f.other)).skip, none);
  const off = policy.offWorks(list.topics, list.skip); assert.deepEqual([...off].sort(), ['r1:m1', 'r1:m2', 'r2:v1']); assert.deepEqual(policy.toSkip(list.topics, off), skip);
});
test('looking inside gives links only for this teacher’s own approved works', async () => {
  const f = fixture(), {items} = await f.server.workViews(f.host, ['r1:p1', 'r2:v1', 'r2:w1', 'r3:d1', 'x1:o1']);
  assert.deepEqual(items.map(i => i.key), ['r1:p1', 'r2:v1']); assert.equal(items[0].text, '봄이 왔다'); assert.equal(items[1].video, 'signed:v/1.mp4');
  await assert.rejects(f.server.workViews(f.host, []), status(400)); await assert.rejects(f.server.workViews(f.host, Array.from({length: 61}, (_, n) => 'r1:a' + n)), status(400));
});
test('search finds by title, child, kind and origin, inside the period and for one child', async () => {
  const f = fixture(), {topics} = await f.server.topicList(f.host), all = {from: '2026-03-01', to: '2027-02-28', studentId: '', shape: 'all', made: 'all', text: ''};
  const found = more => policy.searchTopics(topics, {...all, ...more}).flatMap(s => s.works.map(w => w.key)).sort();
  assert.deepEqual(found({text: '수학'}), ['r1:m1', 'r1:m2']); assert.deepEqual(found({text: '수학 하늘'}), ['r1:m1']); assert.deepEqual(found({shape: 'video'}), ['r2:v1']); assert.deepEqual(found({shape: 'text'}), ['r1:p1']); assert.deepEqual(found({shape: 'other'}), []);
  assert.deepEqual(found({made: 'exhibition'}), ['r2:g1', 'r2:v1']); assert.deepEqual(found({studentId: 's2'}), ['r1:m2', 'r2:v1']); assert.deepEqual(found({from: '2026-06-01'}), []); assert.equal(found({}).length, 5);
});
test('a child is recognised in a file name only when it is certain', () => {
  const s = [{id: '1', name: '김하늘'}, {id: '2', name: '이바다'}, {id: '3', name: '하늘'}];
  assert.equal(policy.childInFileName('김하늘_운동회.jpg', s), '1'); assert.equal(policy.childInFileName('김하늘 이바다.jpg', s), ''); assert.equal(policy.childInFileName('IMG_1.jpg', s), ''); assert.equal(policy.childInFileName('이바다.jpg'.normalize('NFD'), s), '2');
});
test('an added picture becomes a title of its own, goes in the child’s part, and never touches an exhibition', async () => {
  const f = fixture(), before = JSON.stringify([...f.data].filter(([k]) => k.startsWith('exhibitions/'))), [slot] = await add(f);
  assert.equal((await f.server.topicList(f.host)).topics.some(t => t.made === 'added'), false, 'not before it has arrived');
  await f.added.finishAdded(f.host, slot.id); await f.added.finishAdded(f.host, slot.id);
  const topic = (await f.server.topicList(f.host)).topics.find(t => t.made === 'added'), row = f.data.get('classBookAdded/' + slot.id);
  assert.equal(topic.key, 'add~top1'); assert.equal(topic.title, '운동회'); assert.equal(topic.works[0].who, '바다'); assert.deepEqual([row.width, row.height], [60, 40]);
  assert.equal(f.data.get('exhibitionStorage/t1').usedBytes, 100 + [...f.files.values()].reduce((n, b) => n + b.length, 0)); assert.equal(f.files.size, 3);
  assert.equal((await f.server.preview(f.host, input)).works, 6); assert.equal((await f.server.preview(f.host, {...input, skip: {topics: ['add~top1'], works: []}})).works, 5); assert.equal((await f.server.preview(f.host, {...input, kind: 'student', studentId: 's1'})).works, 2);
  assert.match((await f.server.workViews(f.host, ['add:' + slot.id])).items[0].full, /^signed:book-added\/t1\//); assert.deepEqual((await f.server.workViews(f.other, ['add:' + slot.id])).items, []);
  assert.equal(await f.added.addedStale(f.host, [{artworkId: slot.id, sourcePath: row.displayPath}]), false);
  await assert.rejects(f.added.removeAdded(f.other, slot.id), status(404)); await f.added.removeAdded(f.host, slot.id);
  assert.equal(await f.added.addedStale(f.host, [{artworkId: slot.id, sourcePath: row.displayPath}]), true); assert.equal(f.data.get('exhibitionStorage/t1').usedBytes, 100); assert.equal(f.files.size, 0);
  assert.equal(JSON.stringify([...f.data].filter(([k]) => k.startsWith('exhibitions/'))), before);
});
test('wrong files, children, titles and unfinished uploads are refused; an upload that never came is cleared', async () => {
  const f = fixture();
  await assert.rejects(add(f, 1, {type: 'application/pdf'}), status(400)); await assert.rejects(add(f, 1, {studentId: 's9'}), status(400)); await assert.rejects(add(f, 21), status(400));
  await assert.rejects(f.added.addFiles(f.host, {topicId: 't', title: ' ', files: [{type: 'image/png', size: 1, studentId: ''}]}, ''), status(400));
  assert.equal([...f.data.keys()].some(k => k.startsWith('classBookAdded/')), false);
  const [slot] = await add(f), path = slot.uploadUrl.slice(4); f.files.delete(path); await assert.rejects(f.added.finishAdded(f.host, slot.id), status(409));
  f.files.set(path, Buffer.alloc(f.data.get('classBookAdded/' + slot.id).size)); await assert.rejects(f.added.finishAdded(f.host, slot.id), status(400));
  assert.equal(f.data.get('exhibitionStorage/t1').usedBytes, 100);
  f.data.get('classBookAdded/' + slot.id).createdAt = '2026-01-01T00:00:00Z'; await add(f); assert.equal(f.data.has('classBookAdded/' + slot.id), false); assert.equal(f.files.has(path), false);
});

test('the 문집 서랍 holds keys only, keeps what a teacher took out in mind, and refuses works that are not theirs', async () => {
  const f = fixture(); await f.drawer.editDrawer(f.host, {add: ['r1:m1', 'r2:v1', 'r1:m1']});
  assert.deepEqual(await f.drawer.drawerWorks(f.host), ['r1:m1', 'r2:v1']); assert.deepEqual(await f.drawer.drawerWorks(f.other), []);
  assert.deepEqual((await f.drawer.editDrawer(f.host, {add: ['r1:p1'], remove: ['r1:m1']})).works, ['r2:v1', 'r1:p1']); assert.deepEqual(f.data.get('classBookDrawers/c1').out, ['r1:m1']);
  await f.drawer.editDrawer(f.host, {add: ['r1:m1']}); assert.deepEqual(f.data.get('classBookDrawers/c1').out, []);
  for (const add of [['x1:o1'], ['nowhere:1'], ['add:none']]) await assert.rejects(f.drawer.editDrawer(f.host, {add}), status(404));
  await assert.rejects(f.drawer.editDrawer(f.host, {}), status(400)); for (const add of ['r1:m1', ['../x'], [1]]) await assert.rejects(f.drawer.editDrawer(f.host, {add}), policy.BookInputError);
  assert.deepEqual((await f.drawer.drawerCounts('t1', [{id: 'c1'}, {id: 'c2'}])).map(c => c.drawer), [3, 0]); assert.deepEqual((await f.server.topicList(f.host)).drawer, ['r2:v1', 'r1:p1', 'r1:m1']);
});
test('a book from the drawer holds the drawer’s works that still hang, whatever was skipped, and nothing else', async () => {
  const f = fixture(), only = ['r1:m1', 'r2:v1', 'r1:gone', 'x1:o1', 'r2:w1'];
  assert.equal((await f.server.preview(f.host, {...input, only, skip: {topics: ['r2'], works: ['r1:m1']}})).works, 2);
  await assert.rejects(f.server.preview(f.host, {...input, only: []}), status(400)); await assert.rejects(f.server.preview(f.host, {...input, only: 'all'}), policy.BookInputError);
  await f.drawer.editDrawer(f.host, {add: ['r1:m1', 'r2:v1', 'r2:w1']}); const look = await f.server.drawerLook(f.host); assert.equal(look.count, 2, 'a waiting work is not counted'); assert.deepEqual(look.latest.map(v => v.key), ['r2:v1', 'r1:m1']);
});
test('the list off the ontology and the list off the rooms are the same list', async () => {
  const f = fixture(), plain = await f.server.topicList(f.host), rows = plain.topics.flatMap(t => t.works.map(w => ({key: w.key, topic: t.key, topicTitle: t.title, room: t.room, title: w.title, made: t.made, kind: w.video ? 'video' : 'photo', date: w.date, studentId: w.studentId, number: 0, who: w.who, hasText: !!w.text, hasSound: !!w.sound, tags: t.tags})));
  f.map.works = rows; assert.deepEqual(await f.server.topicList(f.host), plain);
  assert.ok(plain.topics.find(t => t.key === 'r1~math').tags.includes('수학'));
});
test('search also reads hashtags, and a month is not found inside another', () => {
  const w = key => ({key, title: 'x', who: '하늘', studentId: 's1', date: '2026-11-02'}), topics = [{key: 'a', title: '리코더 연습', room: '방', made: 'homework', date: '', works: [w('a:1')], tags: ['음악', '11월']}, {key: 'b', title: '받아쓰기', room: '방', made: 'homework', date: '', works: [w('b:1')], tags: ['국어', '1월']}];
  const find = text => policy.searchTopics(topics, {from: '2026-01-01', to: '2027-01-01', studentId: '', shape: 'all', made: 'all', text}).map(s => s.topic.key);
  assert.deepEqual(find('음악'), ['a']); assert.deepEqual(find('#국어'), ['b']); assert.deepEqual(find('1월'), ['b']); assert.deepEqual(find('11월 하늘'), ['a']); assert.deepEqual(find('받아 쓰기'), ['b']); assert.deepEqual(find(''), ['a', 'b']);
});
