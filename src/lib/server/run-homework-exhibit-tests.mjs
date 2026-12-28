import fs from 'node:fs';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';

function load(file, imports = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true}}).outputText;
  const module = {exports: {}};
  new Function('require', 'module', 'exports', compiled)(name => imports[name] ?? {}, module, module.exports);
  return module.exports;
}
const policy = load('./policy.ts', {'../assignment-submission': load('../assignment-submission.ts')});
const exhibitionPolicy = load('./exhibition-policy.ts', {'./policy': policy});
const syncPolicy = load('./homework-sync-policy.ts', {'./policy': policy, './exhibition-policy': exhibitionPolicy});

function fixture(extra = {}) {
  const data = new Map(Object.entries({
    'classes/c1': {ownerUid: 't1', name: '4학년 2반', grade: 4, year: 2026},
    'classes/c1/students/p1': {name: '하늘', number: 1}, 'classes/c1/students/p2': {name: '바다', number: 2},
    'assignments/h1': {classId: 'c1', title: '우리 동네', visibility: 'hidden'},
    'submissions/h1_p1': {assignmentId: 'h1', studentId: 'p1', studentName: '하늘', attemptId: 'a1', text: '우리 집이에요', submittedAt: '2026-04-02T01:00:00.000Z', uploads: [{path: 'hw/p1.jpg', contentType: 'image/jpeg'}]},
    'submissions/h1_p2': {assignmentId: 'h1', studentId: 'p2', studentName: '바다', attemptId: 'a2', text: '글만 썼어요', submittedAt: '2026-04-02T01:00:00.000Z', uploads: []},
    ...extra,
  }).map(([key, value]) => [key, structuredClone(value)]));
  const files = new Set(), deleted = [];
  const snap = path => ({id: path.split('/').at(-1), ref: ref(path), exists: data.has(path), data: () => data.has(path) ? structuredClone(data.get(path)) : undefined});
  const ref = path => ({id: path.split('/').at(-1), path, get: async () => snap(path), set: async value => {data.set(path, value);}, collection: name => collection(`${path}/${name}`)});
  const collection = (path, filters = []) => ({doc: name => ref(`${path}/${name}`), where: (key, _op, value) => collection(path, [...filters, [key, value]]), limit: () => collection(path, filters),
    get: async () => {const docs = [...data.keys()].filter(key => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/')).map(snap).filter(doc => filters.every(([key, value]) => doc.data()[key] === value)); return {docs, size: docs.length};}});
  const db = {doc: ref, collection, runTransaction: async run => {
    const writes = [], result = await run({get: async item => snap(item.path), set: (item, value) => writes.push([item.path, value]), create: (item, value) => {assert.equal(data.has(item.path), false); writes.push([item.path, value]);}, update: (item, value) => writes.push([item.path, {...data.get(item.path), ...value}])});
    writes.forEach(([path, value]) => data.set(path, value)); return result;
  }};
  const image = {metadata: async () => ({width: 800, height: 600}), clone: () => image, rotate: () => image, resize: () => image, webp: () => image, toBuffer: async () => Buffer.alloc(10)};
  const bucket = {file: path => ({download: async () => [Buffer.alloc(4)], save: async () => {files.add(path);}, delete: async () => {files.delete(path); deleted.push(path);}})};
  const cleaned = [], admin = {db: () => db, bucket: () => bucket};
  const sync = load('./homework-sync.ts', {'./admin': admin, './policy': policy, './exhibition-policy': exhibitionPolicy, './homework-sync-policy': syncPolicy, './participation-policy': {}, 'node:crypto': crypto,
    'firebase-admin/firestore': {FieldValue: {}}, sharp: {default: () => image, __esModule: true}, '../storage-cache': {}, '../exhibition-metadata': {artworkToday: day => day.toISOString().slice(0, 10)}, '../exhibition-tags': {autoTags: () => []},
    '@/modules/artwork-extensions/types': {moduleOptions: () => ({})}, '../submission-edit': load('../submission-edit.ts'), './exhibitions': {cleanupReplacedArtworks: async (_owner, jobs) => {cleaned.push(...jobs);}}});
  const state = {ctx: {uid: 't1', role: 'teacher'}};
  const book = load('../../modules/class-book/policy.ts', {'./types': {TEMPLATES: []}}), drawer = load('../../modules/class-book/drawer.ts', {'@/lib/server/admin': admin, '@/lib/server/policy': policy, './policy': book});
  const route = load('./homework-exhibit.ts', {'@/modules/class-book/drawer': drawer, './admin': admin, './auth': {assertOrigin() {}, requireTeacher: async () => state.ctx}, './policy': policy, './exhibition-policy': exhibitionPolicy, './homework-sync': sync, './homework-sync-policy': syncPolicy, 'node:crypto': crypto, 'next/server': {NextResponse: {json: Response.json.bind(Response)}}});
  const send = async body => {const response = await route.handleHomeworkExhibit(new Request('http://x', {method: 'POST', body: JSON.stringify({includeText: true, ...body})}), 'h1'); return {status: response.status, ...await response.json()};};
  return {data, files, deleted, cleaned, state, send, sync};
}
const room = (extra = {}) => ({classId: 'c1', ownerUid: 't1', title: '봄 전시실', status: 'open', artworkCount: 0, approvedCount: 0, ...extra});
const works = (f, roomId) => [...f.data].filter(([key]) => key.startsWith(`exhibitions/${roomId}/artworks/`)).map(([, value]) => value);
const p1 = [{id: 'h1_p1', version: 'a1'}], newRoom = {title: '숙제 전시', requestId: 'r1'};

test('late homework, even from a hidden room, opens a new exhibition once and is hung approved with its words', async () => {
  const f = fixture(), first = await f.send({newRoom, submissions: p1}), again = await f.send({newRoom, submissions: p1});
  assert.deepEqual(first.results, [{id: 'h1_p1', outcome: 'created'}]);
  assert.equal(again.exhibition.id, first.exhibition.id); assert.equal(again.results[0].outcome, 'existing');
  const saved = f.data.get(`exhibitions/${first.exhibition.id}`), art = works(f, first.exhibition.id)[0];
  assert.equal(saved.status, 'open'); assert.equal(saved.artworkCount, 1); assert.equal(saved.approvedCount, 1); assert.equal(saved.linkedAssignmentId, undefined);
  assert.equal(art.status, 'approved'); assert.equal(art.description, '우리 집이에요'); assert.equal(art.artworkDate, '2026-04-02'); assert.equal(art.source.submissionId, 'h1_p1');
  assert.equal(f.data.get('assignments/h1').sync, undefined);
});

test('a different work already in the room stays and the homework hangs beside it, with or without a slot', async () => {
  for (const slot of [true, false]) {
    const drawn = {studentId: 'p1', uploadId: 'mine', displayPath: 'x/y/mine/d.webp', status: 'approved'};
    const f = fixture({'exhibitions/e1': room({artworkCount: 1}), 'exhibitions/e1/artworks/w1': drawn, ...(slot ? {'exhibitions/e1/studentWorks/p1': {artworkId: 'w1'}} : {})});
    assert.equal((await f.send({exhibitionId: 'e1', submissions: p1})).results[0].outcome, 'created');
    assert.deepEqual(f.data.get('exhibitions/e1/artworks/w1'), drawn); assert.equal(works(f, 'e1').length, 2); assert.equal(f.data.get('exhibitions/e1').artworkCount, 2);
    assert.equal((await f.send({exhibitionId: 'e1', submissions: p1})).results[0].outcome, 'existing'); assert.equal(f.data.get('exhibitions/e1').artworkCount, 2);
  }
});

test('a newer answer replaces only its own older copy; the words are optional', async () => {
  const f = fixture({'exhibitions/e1': room()});
  await f.send({exhibitionId: 'e1', submissions: p1});
  f.data.set('submissions/h1_p1', {...f.data.get('submissions/h1_p1'), attemptId: 'a9'});
  assert.equal((await f.send({exhibitionId: 'e1', submissions: p1})).results[0].outcome, 'changed');
  assert.equal((await f.send({exhibitionId: 'e1', includeText: false, submissions: [{id: 'h1_p1', version: 'a9'}]})).results[0].outcome, 'updated');
  assert.equal(f.data.get('exhibitions/e1').artworkCount, 1); assert.equal(works(f, 'e1')[0].description, ''); assert.equal(f.cleaned.length, 1);
});

test('text-only, cleared and foreign answers are not hung', async () => {
  const f = fixture({'exhibitions/e1': room(), 'submissions/h2_p1': {assignmentId: 'h2', studentId: 'p1', attemptId: 'a1'}});
  f.data.set('submissions/h1_p1', {...f.data.get('submissions/h1_p1'), filesRemoved: {purgeAt: 'x'}});
  const sent = await f.send({exhibitionId: 'e1', submissions: [...p1, {id: 'h1_p2', version: 'a2'}, {id: 'h2_p1', version: 'a1'}]});
  assert.deepEqual(sent.results.map(row => row.outcome), ['nofile', 'nofile', 'changed']); assert.equal(f.data.get('exhibitions/e1').artworkCount, 0);
});

test('other classes and other teachers are refused; a room another homework fills is fine', async () => {
  const f = fixture({'exhibitions/other': room({classId: 'c2'}), 'exhibitions/auto': room({linkedAssignmentId: 'h7'}), 'exhibitions/own': room({linkedAssignmentId: 'h1'})});
  assert.equal((await f.send({exhibitionId: 'other', submissions: p1})).status, 404);
  assert.equal((await f.send({exhibitionId: 'auto', submissions: p1})).results[0].outcome, 'created');
  assert.equal((await f.send({exhibitionId: 'own', submissions: p1})).results[0].outcome, 'created');
  f.state.ctx = {uid: 't2', role: 'teacher'};
  assert.equal((await f.send({newRoom, submissions: p1})).status, 403);
});

test('a new room opens in the chosen hall, and an unknown hall is refused', async () => {
  const f = fixture(), sent = await f.send({newRoom: {...newRoom, theme: 'saturn'}, submissions: p1});
  assert.equal(f.data.get(`exhibitions/${sent.exhibition.id}`).theme, 'saturn');
  assert.equal((await f.send({newRoom: {...newRoom, requestId: 'r2', theme: 'mars'}, submissions: p1})).status, 400);
});

test('two homework rooms feeding one exhibition keep both works; a resubmission replaces only its own', async () => {
  const f = fixture({'exhibitions/e1': room(), 'assignments/h2': {classId: 'c1', title: '가을', sync: {exhibitionId: 'e1', boardId: null}}, 'submissions/h2_p1': {assignmentId: 'h2', studentId: 'p1', studentName: '하늘', attemptId: 'b1', submittedAt: '2026-05-02T01:00:00.000Z', uploads: [{path: 'hw/2.jpg', contentType: 'image/jpeg'}]}});
  f.data.set('assignments/h1', {...f.data.get('assignments/h1'), sync: {exhibitionId: 'e1', boardId: null}});
  await f.sync.syncSubmission('h1', 'p1'); await f.sync.syncSubmission('h2', 'p1');
  assert.deepEqual(works(f, 'e1').map(art => art.source.assignmentId).sort(), ['h1', 'h2']);
  f.data.set('submissions/h2_p1', {...f.data.get('submissions/h2_p1'), attemptId: 'b2'});
  await f.sync.syncSubmission('h2', 'p1');
  assert.deepEqual(works(f, 'e1').map(art => art.source.attemptId).sort(), ['a1', 'b2']); assert.equal(f.data.get('exhibitions/e1').artworkCount, 2); assert.equal(f.cleaned.length, 1);
});

test('a deleted submission leaves every room this homework ever fed, and only its own work', async () => {
  const f = fixture({'exhibitions/old': room(), 'exhibitions/e1': room({artworkCount: 1, approvedCount: 1}), 'exhibitions/e1/artworks/w1': {studentId: 'p1', status: 'approved'}});
  for (const exhibitionId of ['old', 'e1']) {f.data.set('assignments/h1', {...f.data.get('assignments/h1'), sync: {exhibitionId, boardId: null}, pastExhibitionIds: ['old']}); f.data.delete('homeworkSync/h1_p1'); await f.sync.syncSubmission('h1', 'p1');}
  await f.sync.setSyncedWithdrawn('h1', 'p1', true);
  assert.deepEqual([...works(f, 'old'), ...works(f, 'e1')].map(art => [!!art.source, art.status]).sort(), [[false, 'approved'], [true, 'hidden'], [true, 'hidden']]);
});

test('the automatic sync hangs beside an uploaded work and keeps the id of a copy hung before', async () => {
  const f = fixture({'exhibitions/e1': room({artworkCount: 1, approvedCount: 1}), 'exhibitions/e1/artworks/w1': {studentId: 'p1', uploadId: 'mine', displayPath: 'x/y/mine/d.webp', thumbnailPath: 't', status: 'approved'}, 'exhibitions/e1/studentWorks/p1': {artworkId: 'w1'}});
  f.data.set('assignments/h1', {...f.data.get('assignments/h1'), sync: {exhibitionId: 'e1', boardId: null}});
  await f.sync.syncSubmission('h1', 'p1');
  assert.equal(f.data.get('homeworkSync/h1_p1').status, 'synced');
  assert.equal(f.data.get('exhibitions/e1/artworks/w1').uploadId, 'mine');
  assert.equal(works(f, 'e1').find(art => art.source)?.description, ''); assert.equal(f.data.get('exhibitions/e1').artworkCount, 2);
  const old = fixture({'exhibitions/e1': room({artworkCount: 1, approvedCount: 1}), 'exhibitions/e1/artworks/hw_p1': {studentId: 'p1', uploadId: 'older', displayPath: 'x/y/older/d.webp', thumbnailPath: 't', status: 'approved', source: {kind: 'assignment', assignmentId: 'h1', submissionId: 'h1_p1'}}});
  await old.send({exhibitionId: 'e1', submissions: p1});
  assert.equal(works(old, 'e1').length, 1); assert.equal(old.data.get('exhibitions/e1/artworks/hw_p1').source.attemptId, 'a1');
});

test('homework goes into the class book drawer only when asked, and only the works that really hang', async () => {
  const f = fixture({'exhibitions/e1': room()});
  assert.equal('drawer' in await f.send({exhibitionId: 'e1', submissions: p1}), false); assert.equal(f.data.has('classBookDrawers/c1'), false);
  const both = [...p1, {id: 'h1_p2', version: 'a2'}], sent = await f.send({exhibitionId: 'e1', submissions: both, drawer: true});
  assert.equal(sent.drawer, 1, 'the one that already hung goes in, the one without a picture does not');
  const [key] = f.data.get('classBookDrawers/c1').works; assert.ok(f.data.has(`exhibitions/e1/artworks/${key.split(':')[1]}`)); assert.equal(f.data.get('classBookDrawers/c1').ownerUid, 't1');
  await f.send({exhibitionId: 'e1', submissions: both, drawer: true}); assert.equal(f.data.get('classBookDrawers/c1').works.length, 1);
});

test('a tidied homework photo hangs tidied with the handed-in one beside it, and a later change keeps what the teacher set', async () => {
  const f = fixture({'exhibitions/e1': room()}), original = {path: 'hw/p1.jpg', thumbnailPath: null}, photo = more => f.data.set('submissions/h1_p1', {...f.data.get('submissions/h1_p1'), uploads: [{contentType: 'image/jpeg', ...more}]});
  f.data.set('assignments/h1', {...f.data.get('assignments/h1'), sync: {exhibitionId: 'e1', boardId: null}});
  photo({path: 'hw/tidy-1', photoAt: 't1', tidy: {recipe: {clear: 1}, original}}); await f.sync.syncSubmission('h1', 'p1');
  const first = works(f, 'e1')[0]; assert.match(first.displayPath, /\/tidy\.webp$/); assert.match(first.tidy.original.displayPath, /\/display\.webp$/); assert.equal(f.files.size, 4); assert.equal(first.storedBytes, 40); assert.equal(first.tidy.bytes, 20);
  await f.sync.syncSubmission('h1', 'p1'); assert.equal(works(f, 'e1')[0].uploadId, first.uploadId);
  // The teacher hides and renames the work; then the photo of the same answer is put back in the homework.
  const key = [...f.data.keys()].find(name => name.startsWith('exhibitions/e1/artworks/')); f.data.set(key, {...f.data.get(key), status: 'hidden', title: '새 제목'}); f.data.set('exhibitions/e1', {...f.data.get('exhibitions/e1'), approvedCount: 0});
  photo({path: 'hw/p1.jpg', photoAt: 't2', tidy: {recipe: {clear: 1}, original, off: true}}); await f.sync.syncSubmission('h1', 'p1');
  const now = works(f, 'e1')[0]; assert.notEqual(now.uploadId, first.uploadId); assert.match(now.displayPath, /\/display\.webp$/); assert.equal(now.tidy, undefined); assert.equal(now.status, 'hidden'); assert.equal(now.title, '새 제목');
  assert.equal(works(f, 'e1').length, 1); assert.equal(f.data.get('exhibitions/e1').approvedCount, 0); assert.equal(f.data.get('exhibitions/e1').artworkCount, 1); assert.equal(f.cleaned.length, 1);
});
