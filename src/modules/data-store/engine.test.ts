import test from 'node:test';
import assert from 'node:assert/strict';
import {prefilter, runQuery, parsePath, type Candidate, type StructuredQuery} from './query-engine';
import {compareValues, typeOrder} from './value-order';

// The real SDK (offline: no network is used to build queries or encode values). Injected by run-tests.mjs.
const {Firestore, Timestamp, FieldPath} = (globalThis as unknown as {firestoreSdk: typeof import('firebase-admin/firestore')}).firestoreSdk;
const fs = new Firestore({projectId: 'demo'});
const serializer = (fs as unknown as {_serializer: {encodeFields(obj: unknown): Candidate['fields']; encodeValue(v: unknown): never}})._serializer;
const docs = (rows: Record<string, Record<string, unknown>>, collection = 'items'): Candidate[] =>
  Object.entries(rows).map(([id, data]) => ({name: (fs.doc(`${collection}/${id}`) as unknown as {formattedName: string}).formattedName, fields: serializer.encodeFields(data)}));
const run = (query: FirebaseFirestore.Query, rows: Candidate[]) => runQuery((query as unknown as {toStructuredQuery(force: boolean): StructuredQuery}).toStructuredQuery(true), rows).map(doc => doc.name.split('/').pop());
const col = fs.collection('items');

const t = (iso: string) => Timestamp.fromDate(new Date(iso));
const data = docs({
  a: {owner: 'u1', n: 3, at: t('2026-01-03T00:00:00Z'), tags: ['x', 'y'], name: '가'},
  b: {owner: 'u1', n: 1.5, at: t('2026-01-01T00:00:00Z'), tags: ['y'], name: 'b'},
  c: {owner: 'u2', n: 2, at: t('2026-01-02T00:00:00Z'), tags: [], name: 'B'},
  d: {owner: 'u1', name: 'Z'},
  e: {owner: 'u1', n: '10', at: '2026-01-05', name: null},
});

test('default order is by document id; equality filters; missing fields never match', () => {
  assert.deepEqual(run(col, data), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(run(col.where('owner', '==', 'u1'), data), ['a', 'b', 'd', 'e']);
  assert.deepEqual(run(col.where('name', '==', null), data), ['e']);
});

test('orderBy drops documents without the field and sorts numbers across int/double', () => {
  assert.deepEqual(run(col.orderBy('n'), data), ['b', 'c', 'a', 'e'], 'numbers before strings');
  assert.deepEqual(run(col.orderBy('n', 'desc').limit(2), data), ['e', 'a']);
});

test('range filters only match the same type, and add an implicit order on that field', () => {
  assert.deepEqual(run(col.where('n', '>=', 2), data), ['c', 'a']);
  assert.deepEqual(run(col.where('at', '<', t('2026-01-03T00:00:00Z')), data), ['b', 'c'], 'the string "2026-01-05" is not a timestamp');
});

test('strings sort by UTF-8 bytes: upper case, lower case, then Hangul', () => {
  assert.deepEqual(run(col.where('name', '>=', ''), data), ['c', 'd', 'b', 'a']);
});

test('in, array-contains and document-id filters', () => {
  assert.deepEqual(run(col.where('owner', 'in', ['u2', 'nobody']), data), ['c']);
  assert.deepEqual(run(col.where('tags', 'array-contains', 'y'), data), ['a', 'b']);
  assert.deepEqual(run(col.where(FieldPath.documentId(), 'in', ['c', 'a']), data), ['a', 'c']);
  assert.deepEqual(run(col.orderBy(FieldPath.documentId(), 'desc').limit(2), data), ['e', 'd']);
});

test('cursors: startAfter values and document ids, endBefore, offset', () => {
  assert.deepEqual(run(col.orderBy('at', 'desc').startAfter(t('2026-01-03T00:00:00Z')), data), ['c', 'b']);
  assert.deepEqual(run(col.orderBy(FieldPath.documentId()).startAfter('b').limit(2), data), ['c', 'd']);
  assert.deepEqual(run(col.orderBy('n').endBefore(3), data), ['b', 'c']);
  assert.deepEqual(run(col.orderBy('n').startAt(2).endAt(3), data), ['c', 'a']);
  assert.deepEqual(run(col.orderBy('n').offset(1).limit(2), data), ['c', 'a']);
  // Tie-break on the document id after an equal value.
  const ties = docs({p: {v: 1}, q: {v: 1}, r: {v: 1}});
  assert.deepEqual(run(col.orderBy('v').orderBy(FieldPath.documentId()).startAfter(1, 'p'), ties), ['q', 'r']);
});

test('select keeps only the named fields (nested too)', () => {
  const rows = docs({a: {x: 1, y: {z: 2, w: 3}, s: 'k'}}).map(doc => ({...doc, row: 7}));
  const [doc] = runQuery((col.select('y.z', 's') as unknown as {toStructuredQuery(force: boolean): StructuredQuery}).toStructuredQuery(true), rows);
  assert.deepEqual(Object.keys(doc.fields).sort(), ['s', 'y']);
  assert.deepEqual(Object.keys(doc.fields.y.mapValue!.fields!), ['z']);
  assert.equal((doc as Candidate & {row?: number}).row, 7, 'extra candidate data (the stored row) survives the projection');
});

test('OR filters and composite AND', () => {
  const {Filter} = (globalThis as unknown as {firestoreSdk: typeof import('firebase-admin/firestore')}).firestoreSdk;
  assert.deepEqual(run(col.where(Filter.or(Filter.where('owner', '==', 'u2'), Filter.where('name', '==', 'Z'))), data), ['c', 'd']);
  assert.deepEqual(run(col.where('owner', '==', 'u1').where('n', '<', 3), data), ['b']);
});

test('the SQL pre-filter is a superset: equality as containment, ranges widened, document ids as a list', () => {
  const q = (query: FirebaseFirestore.Query) => prefilter((query as unknown as {toStructuredQuery(force: boolean): StructuredQuery}).toStructuredQuery(true));
  assert.deepEqual(q(col.where('owner', '==', 'u1').where('tags', 'array-contains', 'y')).contains, [{owner: 'u1'}, {tags: ['y']}]);
  assert.deepEqual(q(col.where('a.b', '==', 1)).contains, [{a: {b: 1}}]);
  assert.deepEqual(q(col.where('at', '==', t('2026-01-01T00:00:00Z'))).contains, [], 'timestamps are checked in code, not by containment');
  assert.deepEqual(q(col.where(FieldPath.documentId(), 'in', ['x', 'y'])).ids, ['x', 'y']);
  const [range] = q(col.where('at', '>', t('2026-01-02T00:00:00Z'))).ranges;
  assert.deepEqual(range, {path: ['at'], kind: 'ts', op: '>=', value: '2026-01-01T23:59:59.000Z'});
});

test('value order across types matches Firestore', () => {
  const values = [null, true, 1, t('2026-01-01T00:00:00Z'), 'a', Buffer.from('a'), fs.doc('a/b')].map(value => serializer.encodeValue(value));
  for (let i = 1; i < values.length; i++) assert.equal(compareValues(values[i - 1], values[i]), -1);
  assert.deepEqual(values.map(typeOrder), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parsePath('a.`b.c`.d'), ['a', 'b.c', 'd']);
});
