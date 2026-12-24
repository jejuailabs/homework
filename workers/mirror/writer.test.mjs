/** The map writer on a real Postgres engine in memory: many documents at once must leave the same map as one after another. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {applyMany, masker, resetBerryUsers} from './ontology-writer.mjs';

const DOCS = [
  ['assignments/a1', {classId: 'c1', ownerUid: 't1', title: '하람이 칭찬 쓰기', dueAt: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z'}],
  ['assignments/x1', {classId: 'c9', ownerUid: 't9', title: '남의 숙제'}],
  ['classes/c1', {ownerUid: 't1', name: '3-1'}],
  ['classes/c1/students/s1', {number: 7, name: '김하람'}], ['classes/c1/students/s2', {number: 12, name: '이도윤'}],
  ['exhibitions/e1', {classId: 'c1', ownerUid: 't1', title: '김하람 개인전', linkedAssignmentId: 'a1', tags: ['미술']}],
  ['exhibitions/e1/artworks/w1', {classId: 'c1', studentId: 's1', studentNumber: 7, status: 'approved'}],
  ['strangeThings/z1', {}], ['strangeThings/z2', {}],
  ['submissions/x1', {assignmentId: 'a1', classId: 'c1', studentId: 's2', submittedAt: '2026-01-02T00:00:00.000Z'}],
];
async function open() {
  const pg = new PGlite();
  await pg.exec(`create schema ourclass; create table ourclass.docs (path text primary key, collection text, parent text, id text, data jsonb);
    create table ourclass.unmapped (collection text primary key, sample_path text, last_seen timestamptz default now(), count bigint not null default 1); create table public.users (uid text primary key); insert into users values ('t1');
    create table public.ontology_nodes (uid text references users, id text, node_type text, label_masked text check (char_length(label_masked) <= 120), summary text, source_ref text, metadata jsonb not null, updated_at timestamptz default now(), src text, primary key (uid, id));
    create table public.ontology_edges (uid text, from_node text, relation text, to_node text, weight real, source_type text, confidence real, status text, evidence text, metadata jsonb, updated_at timestamptz default now(), src text, primary key (uid, from_node, relation, to_node),
      foreign key (uid, from_node) references ontology_nodes on delete cascade, foreign key (uid, to_node) references ontology_nodes on delete cascade)`);
  for (const [path, data] of DOCS) {const p = path.split('/'); await pg.query('insert into ourclass.docs values ($1,$2,$3,$4,$5)', [path, p.at(-2), p.slice(0, -2).join('/'), p.at(-1), JSON.stringify(data)]);}
  const on = run => {
    const sql = async (parts, ...values) => (await run.query(parts.reduce((all, part, i) => `${all}$${i}${part}`), values)).rows;
    return Object.assign(sql, {json: v => JSON.stringify(v), unsafe: async (query, values) => (await run.query(query, values)).rows, begin: work => pg.transaction(tx => work(on(tx)))});
  };
  resetBerryUsers();
  const rows = async q => (await pg.query(q)).rows;
  return {pg, sql: on(pg), map: async () => ({nodes: await rows('select uid, id, node_type, label_masked, source_ref, metadata, src from ontology_nodes order by 1, 2'),
    edges: await rows('select uid, from_node, relation, to_node, status, src from ontology_edges order by 1, 2, 3, 4'), unmapped: await rows('select collection, sample_path, count from ourclass.unmapped')})};
}
const docs = DOCS.map(([path, data]) => ({path, data}));

test('many at once and one after another leave the same map', async () => {
  const one = await open(), many = await open();
  for (const doc of docs) await applyMany(one.sql, [doc]);
  const outcomes = await applyMany(many.sql, docs), map = await many.map();
  assert.deepEqual(map, await one.map());
  assert.equal(outcomes.filter(o => o === 'unmapped').length, 2); assert.equal(outcomes[1], 'not-berry-user');
  assert.ok(map.edges.some(e => e.relation === 'late' && e.from_node === 'student:c1:12')); assert.ok(!map.edges.some(e => e.relation === 'missed' && e.from_node === 'student:c1:12'), 'the hand-in clears the missed link');
  await applyMany(many.sql, docs); assert.deepEqual((await many.map()).nodes, map.nodes, 'doing it again changes nothing');
});
test('what a teacher decided stays, and a deleted document takes its rows with it', async () => {
  const {pg, sql, map} = await open(); await applyMany(sql, docs);
  await pg.query(`update ontology_edges set status = 'rejected' where relation = 'made'`); await pg.query(`update ontology_edges set source_type = 'teacher', weight = 5 where relation = 'shown_in'`);
  await applyMany(sql, docs);
  assert.equal((await map()).edges.find(e => e.relation === 'made').status, 'rejected');
  assert.equal((await pg.query(`select weight from ontology_edges where relation = 'shown_in'`)).rows[0].weight, 5);
  await applyMany(sql, [{path: 'exhibitions/e1', data: null}]);
  assert.ok(!(await map()).nodes.some(n => n.id === 'exhibition:e1'));
});
test('a child’s name in a title reaches the map only as a number', async () => {
  const {sql, map} = await open(); await applyMany(sql, docs);
  const {nodes} = await map(), label = id => nodes.find(n => n.id === id).label_masked;
  assert.equal(label('exhibition:e1'), '학생 07 개인전'); assert.equal(label('assignment:a1'), '학생 07이 칭찬 쓰기');
  await applyMany(sql, [{path: 'moduleVoices/v1', data: {ownerUid: 't1', classId: 'c1', title: '김하람', recordIds: []}}]); assert.equal((await sql`select label_masked l from public.ontology_nodes where id = 'voice:v1'`)[0].l, '학생 07', 'a recording named after the child');
  assert.equal(/하람|도윤/.test(JSON.stringify(nodes)), false);
  const mask = masker([{name: '김민준', number: 1}, {name: '이민준', number: 2}, {name: '남궁솔', number: 3}, {name: '남궁가람', number: 4}]);
  assert.equal(mask('김민준과 민준, 남궁가람, 가람'), '학생 01과 학생, 학생 04, 학생 04');
});
