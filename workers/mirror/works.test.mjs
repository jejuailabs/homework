/** The works layer on a real Postgres engine in memory: the migration, the writer, and the app's finder on top of them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import {applyWorks, layerOf, sweepWorks, workRow} from './works.mjs';

const ts = createRequire(new URL('../../package.json', import.meta.url))('typescript');
function load(file, imports = {}) {
  const code = ts.transpileModule(readFileSync(new URL('../../src/modules/work-map/' + file, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText, module = {exports: {}};
  new Function('require', 'module', 'exports', code)(name => imports[name] ?? {}, module, module.exports);
  return module.exports;
}
const {findWorks, listWorks, mapState} = load('find.ts', {'./policy': load('policy.ts')});
const room = (title, more = {}) => ({ownerUid: 't1', classId: 'c1', status: 'open', title, createdAt: '2026-05-02T00:00:00Z', ...more});
const art = (title, studentId, more = {}) => ({classId: 'c1', status: 'approved', displayPath: 'x', title, studentId, createdAt: '2026-05-02T00:00:00Z', ...more});
const from = assignmentId => ({source: {assignmentId}});
const BASE = {
  'classes/c1/students/s1': {number: 1, name: '김하늘'}, 'classes/c1/students/s2': {number: 2, name: '이바다'}, 'classes/c1/students/s9': {number: 9, name: '전학', disabled: true},
  'assignments/m': {ownerUid: 't1', classId: 'c1', title: '단원평가', description: '수학 익힘책 풀기', createdAt: '2026-05-01T00:00:00Z'}, 'assignments/p': {classId: 'c1', title: '받아쓰기 3회', createdAt: '2026-05-01T00:00:00Z'},
  'exhibitions/r1': room('1학기 모음', {linkedAssignmentIds: ['m', 'p']}), 'exhibitions/r2': room('가을 풍경', {status: 'closed', tags: ['미술', '11월']}), 'exhibitions/r3': room('준비 중', {status: 'draft'}), 'exhibitions/x1': room('남의 방 수학', {ownerUid: 't2'}),
  'exhibitions/r1/artworks/a1': art('단원평가', 's1', from('m')), 'exhibitions/r1/artworks/a2': art('단원평가', 's2', from('m')), 'exhibitions/r1/artworks/a3': art('받아쓰기 3회', 's1', {...from('p'), description: '글'}),
  'exhibitions/r2/artworks/b1': art('단풍', 's2', {artworkDate: '2026-11-03', mediaType: 'video', videoPath: 'v'}), 'exhibitions/r2/artworks/b2': art('모둠 벽화', ''), 'exhibitions/r2/artworks/b3': art('대기', 's1', {status: 'pending'}), 'exhibitions/r2/artworks/b4': art('떠난 아이', 's9'),
  'exhibitions/r3/artworks/d1': art('초안 수학', 's1'), 'exhibitions/x1/artworks/o1': art('남의 수학', 's1'),
  'classBookAdded/n1': {ownerUid: 't1', classId: 'c1', topicId: 'top', title: '가을 운동회', date: '2026-10-05', studentId: '', status: 'ready', displayPath: 'x'}, 'classBookAdded/n2': {ownerUid: 't1', classId: 'c1', topicId: 'top', title: '가을 운동회', date: '2026-10-05', studentId: '', status: 'pending'},
};
let clock = 0;
async function open(docs = BASE) {
  const pg = new PGlite(); await pg.exec(`create schema ourclass; create table ourclass.docs (path text primary key, collection text, parent text, id text, data jsonb, fs_create text, fs_update text, updated_at timestamptz default now())`);
  const migration = readFileSync(new URL('./migrations/001_works.sql', import.meta.url), 'utf8'); await pg.exec(migration); await pg.exec(migration);
  const sql = {unsafe: async (query, values) => (await pg.query(query, values)).rows}, one = {uid: 't1', classId: 'c1'};
  const put = async (path, data) => {const parts = path.split('/'); await pg.query('insert into ourclass.docs values ($1,$2,$3,$4,$5,null,$6) on conflict (path) do update set data = excluded.data, fs_update = excluded.fs_update', [path, parts.at(-2), parts.slice(0, -2).join('/'), parts.at(-1), JSON.stringify(data), String(++clock).padStart(9, '0')]);};
  for (const [path, data] of Object.entries(docs)) await put(path, data);
  return {pg, sql, put, remove: path => pg.query('delete from ourclass.docs where path = $1', [path]), all: async () => applyWorks(sql, (await sql.unsafe('select path from ourclass.docs')).map(r => r.path)), find: async (c, host = one) => findWorks(sql, host, c), state: () => mapState(sql, one)};
}
const keys = found => found.works.map(w => w.key).sort();

test('only rooms, homework, works and added pictures belong to the layer', () => {
  assert.deepEqual(['exhibitions/r', 'assignments/a', 'exhibitions/r/artworks/w', 'classBookAdded/n', 'classes/c', 'exhibitions/r/artworks/w/comments/c', 'studentWorks/x'].map(layerOf), ['topic', 'topic', 'work', 'work', '', '', '']);
  assert.equal(workRow('exhibitions/r/artworks/w', {createdAt: {$ts: '2026-03-31T16:00:00Z'}}).on_date, '2026-04-01');
});
test('one word finds every work it belongs to, also when only a hashtag or the homework says so', async () => {
  const f = await open(); await f.all();
  assert.deepEqual(keys(await f.find({words: ['수학']})), ['r1:a1', 'r1:a2'], 'the titles never say 수학; the homework’s hashtag does');
  assert.deepEqual(keys(await f.find({words: ['받아 쓰기']})), ['r1:a3']); assert.deepEqual(keys(await f.find({any: ['수학', '운동회']})), ['add:n1', 'r1:a1', 'r1:a2']); assert.deepEqual(keys(await f.find({words: ['가을', '#미술']})), ['r2:b1', 'r2:b2']);
  const {works, total, map} = await f.find({words: ['수학']}); assert.equal(total, 6); assert.deepEqual(map, {complete: true, originals: 10, behind: 0}); assert.equal(works[0].topic, 'r1~m'); assert.equal(works[0].topicTitle, '단원평가'); assert.equal(works[0].room, '1학기 모음');
  assert.deepEqual(keys(await f.find({words: ['1월']})), []); assert.deepEqual(keys(await f.find({words: ['11월']})), ['r2:b1', 'r2:b2']); assert.deepEqual(keys(await f.find({words: ['.*']})), []);
});
test('kind, origin, writing, period and child narrow it; works without a child are found too', async () => {
  const f = await open(); await f.all();
  assert.deepEqual(keys(await f.find({kind: 'video'})), ['r2:b1']); assert.deepEqual(keys(await f.find({made: 'homework'})), ['r1:a1', 'r1:a2', 'r1:a3']); assert.deepEqual(keys(await f.find({made: 'added'})), ['add:n1']); assert.deepEqual(keys(await f.find({hasText: true})), ['r1:a3']);
  assert.deepEqual(keys(await f.find({from: '2026-10-01', to: '2026-12-31'})), ['add:n1', 'r2:b1']); assert.deepEqual(keys(await f.find({students: [1]})), ['r1:a1', 'r1:a3']); assert.deepEqual(keys(await f.find({students: [0]})), ['add:n1', 'r2:b2']);
});
test('never another teacher’s works, drafts, waiting works or a child who left', async () => {
  const f = await open(); await f.all(); const everything = keys(await f.find({from: '2000-01-01'}));
  assert.deepEqual(everything, ['add:n1', 'r1:a1', 'r1:a2', 'r1:a3', 'r2:b1', 'r2:b2']);
  assert.deepEqual(keys(await f.find({words: ['수학']}, {uid: 't2', classId: 'c1'})), ['x1:o1']); assert.deepEqual(keys(await f.find({words: ['수학']}, {uid: 't1', classId: 'c2'})), []);
});
test('nothing is cut off: two thousand works in a hundred and twenty rooms are all found', async () => {
  const docs = {'classes/c1/students/s1': BASE['classes/c1/students/s1']};
  for (let r = 0; r < 120; r++) {docs[`exhibitions/q${r}`] = room(`수학 ${r}`); for (let w = 0; w < 17; w++) docs[`exhibitions/q${r}/artworks/w${w}`] = art('풀이', 's1');}
  const f = await open(docs); await f.all(); const found = await f.find({words: ['수학']}); assert.equal(found.works.length, 2040); assert.equal(found.map.complete, true);
});
test('a work the map has not caught up with is counted, not passed over', async () => {
  const f = await open(); await f.all();
  await f.put('exhibitions/r1/artworks/a4', art('단원평가', 's2', from('m'))); assert.deepEqual(await f.state(), {complete: false, originals: 11, behind: 1}); await applyWorks(f.sql, ['exhibitions/r1/artworks/a4']); assert.equal((await f.state()).complete, true); assert.equal((await f.find({words: ['수학']})).works.length, 3);
  await f.put('assignments/m', {...BASE['assignments/m'], title: '국어 평가', description: ''}); assert.equal((await f.state()).behind, 1); await applyWorks(f.sql, ['assignments/m']); assert.equal((await f.find({words: ['수학']})).works.length, 0);
  await f.remove('exhibitions/r2/artworks/b2'); assert.equal((await f.state()).behind, 1); await applyWorks(f.sql, ['exhibitions/r2/artworks/b2']); assert.equal((await f.state()).complete, true);
  await f.remove('classBookAdded/n1'); assert.equal((await f.state()).behind, 1); await sweepWorks(f.sql); assert.equal((await f.state()).complete, true);
});
test('an older version never replaces a newer row, and repeating changes nothing', async () => {
  const f = await open(); await f.all(); const before = JSON.stringify(await f.sql.unsafe('select id, title, seen from ourclass.ontology_works order by id')); await f.all(); assert.equal(JSON.stringify(await f.sql.unsafe('select id, title, seen from ourclass.ontology_works order by id')), before);
  await f.pg.query(`update ourclass.docs set fs_update = '000000000', data = data || '{"title":"옛것"}' where path = 'exhibitions/r1/artworks/a1'`); await applyWorks(f.sql, ['exhibitions/r1/artworks/a1']); assert.equal((await f.find({words: ['옛것']})).works.length, 0);
});
test('the teacher’s list has every work with its name and hashtags', async () => {
  const f = await open({...BASE, 'exhibitions/r2/artworks/b2': art('모둠 벽화', '', {artistName: '우리 모둠'})}); await f.all(); const {works, map} = await listWorks(f.sql, {uid: 't1', classId: 'c1'}), one = key => works.find(w => w.key === key);
  assert.deepEqual(works.map(w => w.key).sort(), ['add:n1', 'r1:a1', 'r1:a2', 'r1:a3', 'r2:b1', 'r2:b2']); assert.equal(map.complete, true);
  assert.equal(one('r1:a1').who, '김하늘'); assert.equal(one('r2:b2').who, '우리 모둠'); assert.equal(one('add:n1').who, ''); assert.ok(one('r1:a1').tags.includes('수학')); assert.equal(one('r1:a3').hasText, true); assert.equal(one('r2:b1').kind, 'video');
});
