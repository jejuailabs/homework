// node src/modules/class-book/run-server-tests.mjs — the real server code on an in-memory store: ownership, ordering, retry, download, delete.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const store = new Map(), files = new Map(), tasks = [], calls = {gather: [], stale: []};
const snap = path => ({id: path.split('/').at(-1), exists: store.has(path), data: () => structuredClone(store.get(path)), ref: doc(path)});
const doc = path => ({path, get: async () => snap(path), create: async v => {if (store.has(path)) throw Error('exists'); store.set(path, structuredClone(v));}, update: async v => {if (!store.has(path)) throw Error('missing'); Object.assign(store.get(path), structuredClone(v));}, delete: async () => {store.delete(path);}});
const T = globalThis.__classBook = {
  db: () => ({doc, collection: name => ({doc: key => doc(`${name}/${key}`), where: (field, _, value) => ({get: async () => ({docs: [...store.keys()].filter(k => k.startsWith(name + '/') && store.get(k)[field] === value).map(snap)})})}), runTransaction: run => run({get: ref => ref.get(), update: (ref, v) => {Object.assign(store.get(ref.path), structuredClone(v));}})}),
  bucket: () => ({file: path => ({save: async v => {files.set(path, v);}, download: async () => [Buffer.from(files.get(path))], getSignedUrl: async o => ['https://signed/' + path + '?' + (o.responseDisposition ?? '')]}), deleteFiles: async ({prefix}) => {for (const key of [...files.keys()]) if (key.startsWith(prefix)) files.delete(key);}}),
  works: [], stale: [], added: [], addedGone: false, ApiError: class extends Error {constructor(status, text, code) {super(text); this.status = status; this.code = code;}},
};
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const g = 'const T = globalThis.__classBook;';
const mocks = {
  'server-only': '', '@/lib/server/admin': g + 'export const db = T.db, bucket = () => ({file: path => ({getSignedUrl: async () => ["https://signed/" + path]})}), classBookBucket = T.bucket, cloudAccessToken = async () => "token";',
  '@/lib/server/policy': g + 'export const ApiError = T.ApiError, id = v => {if (typeof v !== "string" || !/^[\\w-]{1,128}$/.test(v)) throw new ApiError(400, "id"); return v;};',
  '@/lib/server/signed-urls': 'export const stableReadUrl = async p => "https://thumb/" + p;',
  '@/lib/exhibition-tags': 'export const autoTags = () => [], effectiveTags = () => [];', '../work-map/server': 'export const listClassWorks = async () => null;', './drawer': 'export const drawerWorks = async () => [];',
  './added': g + 'export const addedItems = async () => T.added, addedStale = async () => T.addedGone, isAdded = i => !!i.ref?.startsWith("classBookAdded/");',
  '../class-artbook/source': g + 'export const gather = async (h, s, o) => {T.asked = [s, o]; return T.works.filter(w => s.roomIds.includes(w.roomId)).filter(w => !s.studentIds.length || s.studentIds.includes(w.studentId));}, staleReasons = async (h, items) => items.map(i => T.stale.includes(i.artworkId) ? "x" : ""), overview = async () => ({students: [], rooms: []}), hash = v => v;',
};
let code = compile('./server.ts');
for (const [name, source] of Object.entries(mocks)) code = code.replace(`'${name}'`, JSON.stringify(url(source)));
const types = url(compile('./types.ts'));
code = code.replace("'./policy'", JSON.stringify(url(compile('./policy.ts').replace("'./types'", JSON.stringify(types))))).replace(/'(\.\/print\/[^']+)'/g, (_, p) => JSON.stringify(new URL(p, import.meta.url).href));
const api = await import(url(code));
const realFetch = globalThis.fetch;
const host = {ctx: {uid: 't1', role: 'admin'}, classId: 'c1', className: '4-2'}, other = {...host, ctx: {uid: 't2', role: 'admin'}};
const input = {kind: 'class', studentId: '', template: 'gallery', from: '2026-03-01', to: '2027-02-28', title: '우리 책', teacher: '', letter: '', closing: '', formats: ['print', 'ebook']};
const work = (n, studentId, name) => ({key: 'r1:a' + n, origin: 'exhibition', roomId: 'r1', artworkId: 'a' + n, studentId, studentName: name, studentNumber: n, title: 'T' + n, date: '2026-04-01', roomTitle: '봄', description: '', artistName: '', width: 2, height: 1, sourcePath: `full/${n}.webp`, thumbnailPath: `thumb/${n}.webp`, ref: ''});
const reset = configured => {
  store.clear(); files.clear(); tasks.length = 0; T.stale = []; T.added = []; T.addedGone = false; T.works = [work(1, 's1', '하람'), work(2, 's2', '도윤'), work(3, 's1', '하람')];
  store.set('exhibitions/r1', {classId: 'c1', ownerUid: 't1', status: 'closed'});
  if (configured) store.set('runtimeConfig/bookProcessing', {enabled: true, projectId: 'p-1', location: 'asia-northeast3', queue: 'homework-book', workerUrl: 'https://w-1.a.run.app', invokerServiceAccount: 'x@p-1.iam.gserviceaccount.com'});
  globalThis.fetch = async (u, o) => {tasks.push([u, JSON.parse(o.body)]); return new Response('{}');};
};
test.after(() => {globalThis.fetch = realFetch;});
const status = code => error => error.status === code;

test('without a print server nothing is stored, but the preview still works', async () => {
  reset(false);
  await assert.rejects(api.createJob(host, {requestId: 'j1', input}), status(503));
  assert.equal(files.size, 0); assert.equal(store.has('classBooks/j1'), false);
  const shown = await api.preview(host, input);
  assert.equal(shown.works, 3); assert.match(shown.html, /https:\/\/thumb\/thumb\/1\.webp/); assert.equal(shown.html.includes('full/'), false);
});
test('only this teacher’s open or closed rooms are used, and only exhibition works', async () => {
  reset(true);
  store.set('exhibitions/r2', {classId: 'c1', ownerUid: 't1', status: 'draft'}); store.set('exhibitions/r3', {classId: 'c1', ownerUid: 't2', status: 'open'});
  await api.preview(host, input);
  assert.deepEqual(T.asked[0].roomIds, ['r1']); assert.equal(T.asked[0].homework, false); assert.equal(T.asked[0].board, false);
  await assert.rejects(api.preview({...host, classId: 'c9'}, input), status(400));
});
test('one order makes one job and one task, even when the button is pressed twice', async () => {
  reset(true);
  const first = await api.createJob(host, {requestId: 'j1', input}); await api.createJob(host, {requestId: 'j1', input});
  assert.equal(first.job.status, 'queued'); assert.equal(first.job.works, 3); assert.equal(tasks.length, 1);
  assert.deepEqual(JSON.parse(Buffer.from(tasks[0][1].task.httpRequest.body, 'base64').toString()), {jobId: 'j1', version: 0});
  await assert.rejects(api.createJob(host, {requestId: 'j1', input: {...input, title: '다른 책'}}), status(409));
  await assert.rejects(api.createJob(other, {requestId: 'j1', input}), status(409));
  await api.createJob(host, {requestId: 'j2', input});
  await assert.rejects(api.createJob(host, {requestId: 'j3', input}), status(409));
});
test('a child’s book holds nobody else’s name or work', async () => {
  reset(true);
  const {job} = await api.createJob(host, {requestId: 'j1', input: {...input, kind: 'student', studentId: 's1'}});
  const text = files.get('class-artbooks/books/t1/j1/snapshot.json');
  assert.equal(job.studentName, '하람'); assert.equal(text.includes('도윤'), false); assert.equal(text.includes('full/2.webp'), false); assert.equal(text.includes('full/3.webp'), true);
});
test('another teacher cannot see, take, repeat or delete a book', async () => {
  reset(true); await api.createJob(host, {requestId: 'j1', input});
  for (const run of [() => api.jobStatus(other, 'j1'), () => api.downloadLink(other, 'j1', 'ebook'), () => api.retryJob(other, 'j1'), () => api.deleteJob(other, 'j1'), () => api.jobStatus({...host, classId: 'c2'}, 'j1')]) await assert.rejects(run(), status(404));
  assert.ok(store.has('classBooks/j1')); assert.deepEqual((await api.jobList(other)).jobs, []);
});
test('download waits for the book and stops when a work was taken down', async () => {
  reset(true); await api.createJob(host, {requestId: 'j1', input});
  await assert.rejects(api.downloadLink(host, 'j1', 'ebook'), status(409));
  Object.assign(store.get('classBooks/j1'), {status: 'ready', files: [{kind: 'ebook', size: 1, pages: 1}]});
  assert.match((await api.downloadLink(host, 'j1', 'ebook')).url, /ebook\.pdf\?attachment/);
  for (const kind of ['print', '../x', null]) await assert.rejects(api.downloadLink(host, 'j1', kind), status(409));
  T.addedGone = true; await assert.rejects(api.downloadLink(host, 'j1', 'ebook'), status(409)); T.addedGone = false;
  T.stale = ['a2']; await assert.rejects(api.downloadLink(host, 'j1', 'ebook'), status(409));
});
test('making again goes on where it stopped, or leaves out the pictures that cannot be read', async () => {
  reset(true); await api.createJob(host, {requestId: 'j1', input});
  assert.equal((await api.retryJob(host, 'j1')).job.status, 'queued'); assert.equal(tasks.length, 1, 'a waiting book is not started twice');
  Object.assign(store.get('classBooks/j1'), {status: 'failed', error: 'BOOK_FAILED', partsDone: 2});
  await api.retryJob(host, 'j1'); assert.equal(store.get('classBooks/j1').partsDone, 2); assert.equal(store.get('classBooks/j1').version, 1); assert.equal(tasks.length, 2);
  const [first] = JSON.parse(files.get('class-artbooks/books/t1/j1/snapshot.json')).sources;
  Object.assign(store.get('classBooks/j1'), {status: 'failed', error: 'BOOK_PICTURE', broken: [{id: first.id, title: 'T1'}]});
  const {job} = await api.retryJob(host, 'j1');
  assert.equal(job.works, 2); assert.equal(store.get('classBooks/j1').partsDone, 0); assert.equal(files.get('class-artbooks/books/t1/j1/snapshot.json').includes('full/1.webp'), false);
});
test('delete removes the record and the files; old books go when the list opens', async () => {
  reset(true); await api.createJob(host, {requestId: 'j1', input}); await api.deleteJob(host, 'j1');
  assert.equal(store.has('classBooks/j1'), false); assert.equal(files.size, 0);
  await api.createJob(host, {requestId: 'j2', input}); store.get('classBooks/j2').expiresAt = '2020-01-01T00:00:00Z';
  assert.deepEqual((await api.jobList(host)).jobs, []); assert.equal(files.size, 0); assert.ok(store.has('exhibitions/r1'));
});
