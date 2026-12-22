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
const syncPolicy = load('./homework-sync-policy.ts', {'./policy': policy});
const exhibitionPolicy = load('./exhibition-policy.ts', {'./policy': policy});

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
  const route = load('./homework-exhibit.ts', {'./admin': admin, './auth': {assertOrigin() {}, requireTeacher: async () => state.ctx}, './policy': policy, './homework-sync': sync, './homework-sync-policy': syncPolicy, 'node:crypto': crypto, 'next/server': {NextResponse: {json: Response.json.bind(Response)}}});
  const send = async body => {const response = await route.handleHomeworkExhibit(new Request('http://x', {method: 'POST', body: JSON.stringify({includeText: true, ...body})}), 'h1'); return {status: response.status, ...await response.json()};};
  return {data, files, deleted, cleaned, state, send, sync};
}
const room = (extra = {}) => ({classId: 'c1', ownerUid: 't1', title: '봄 전시실', status: 'open', artworkCount: 0, approvedCount: 0, ...extra});
const p1 = [{id: 'h1_p1', version: 'a1'}], newRoom = {title: '숙제 전시', requestId: 'r1'};

test('late homework, even from a hidden room, opens a new exhibition once and is hung approved with its words', async () => {
  const f = fixture(), first = await f.send({newRoom, submissions: p1}), again = await f.send({newRoom, submissions: p1});
  assert.deepEqual(first.results, [{id: 'h1_p1', outcome: 'created'}]);
  assert.equal(again.exhibition.id, first.exhibition.id); assert.equal(again.results[0].outcome, 'existing');
  const saved = f.data.get(`exhibitions/${first.exhibition.id}`), art = f.data.get(`exhibitions/${first.exhibition.id}/artworks/hw_p1`);
  assert.equal(saved.status, 'open'); assert.equal(saved.artworkCount, 1); assert.equal(saved.approvedCount, 1); assert.equal(saved.linkedAssignmentId, undefined);
  assert.equal(art.status, 'approved'); assert.equal(art.description, '우리 집이에요'); assert.equal(art.artworkDate, '2026-04-02'); assert.equal(art.source.submissionId, 'h1_p1');
  assert.equal(f.data.get('assignments/h1').sync, undefined);
});

test('a different work already in the room stays, with or without a slot', async () => {
  for (const slot of [true, false]) {
    const drawn = {studentId: 'p1', uploadId: 'mine', displayPath: 'x/y/mine/d.webp', status: 'approved'};
    const f = fixture({'exhibitions/e1': room({artworkCount: 1}), 'exhibitions/e1/artworks/w1': drawn, ...(slot ? {'exhibitions/e1/studentWorks/p1': {artworkId: 'w1'}} : {})});
    assert.equal((await f.send({exhibitionId: 'e1', submissions: p1})).results[0].outcome, 'occupied');
    assert.deepEqual(f.data.get('exhibitions/e1/artworks/w1'), drawn); assert.equal(f.files.size, 0); assert.equal(f.data.get('exhibitions/e1').artworkCount, 1);
  }
});

test('a newer answer replaces only its own older copy; the words are optional', async () => {
  const f = fixture({'exhibitions/e1': room()});
  await f.send({exhibitionId: 'e1', submissions: p1});
  f.data.set('submissions/h1_p1', {...f.data.get('submissions/h1_p1'), attemptId: 'a9'});
  assert.equal((await f.send({exhibitionId: 'e1', submissions: p1})).results[0].outcome, 'changed');
  assert.equal((await f.send({exhibitionId: 'e1', includeText: false, submissions: [{id: 'h1_p1', version: 'a9'}]})).results[0].outcome, 'updated');
  assert.equal(f.data.get('exhibitions/e1').artworkCount, 1); assert.equal(f.data.get('exhibitions/e1/artworks/hw_p1').description, ''); assert.equal(f.cleaned.length, 1);
});

test('text-only, cleared and foreign answers are not hung', async () => {
  const f = fixture({'exhibitions/e1': room(), 'submissions/h2_p1': {assignmentId: 'h2', studentId: 'p1', attemptId: 'a1'}});
  f.data.set('submissions/h1_p1', {...f.data.get('submissions/h1_p1'), filesRemoved: {purgeAt: 'x'}});
  const sent = await f.send({exhibitionId: 'e1', submissions: [...p1, {id: 'h1_p2', version: 'a2'}, {id: 'h2_p1', version: 'a1'}]});
  assert.deepEqual(sent.results.map(row => row.outcome), ['nofile', 'nofile', 'changed']); assert.equal(f.data.get('exhibitions/e1').artworkCount, 0);
});

test('other classes, other teachers and rooms filled by another homework are refused', async () => {
  const f = fixture({'exhibitions/other': room({classId: 'c2'}), 'exhibitions/auto': room({linkedAssignmentId: 'h7'}), 'exhibitions/own': room({linkedAssignmentId: 'h1'})});
  assert.equal((await f.send({exhibitionId: 'other', submissions: p1})).status, 404);
  assert.equal((await f.send({exhibitionId: 'auto', submissions: p1})).code, 'ROOM_LINKED');
  assert.equal((await f.send({exhibitionId: 'own', submissions: p1})).results[0].outcome, 'created');
  f.state.ctx = {uid: 't2', role: 'teacher'};
  assert.equal((await f.send({newRoom, submissions: p1})).status, 403);
});

test('the automatic sync still replaces whatever its linked room holds', async () => {
  const f = fixture({'exhibitions/e1': room({artworkCount: 1, approvedCount: 1}), 'exhibitions/e1/artworks/w1': {studentId: 'p1', uploadId: 'mine', displayPath: 'x/y/mine/d.webp', thumbnailPath: 't', status: 'approved'}, 'exhibitions/e1/studentWorks/p1': {artworkId: 'w1'}});
  f.data.set('assignments/h1', {...f.data.get('assignments/h1'), sync: {exhibitionId: 'e1', boardId: null}});
  await f.sync.syncSubmission('h1', 'p1');
  assert.equal(f.data.get('homeworkSync/h1_p1').status, 'synced');
  const art = f.data.get('exhibitions/e1/artworks/w1');
  assert.equal(art.source.submissionId, 'h1_p1'); assert.equal(art.description, '');
});
