import fs from 'node:fs';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import sharp from 'sharp';
import * as render from './render.mjs';
import {findPaper, straighten} from './image.mjs';

function load(file, imports = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true}}).outputText;
  const module = {exports: {}};
  // A dynamic import() becomes a require as well, so the same substitutes answer it.
  new Function('require', 'module', 'exports', compiled)(name => imports[name] ?? {}, module, module.exports);
  return module.exports;
}
const policy = load('./policy.ts'), serverPolicy = load('../../lib/server/policy.ts', {'../assignment-submission': load('../../lib/assignment-submission.ts')});
const exhibitionPolicy = load('../../lib/server/exhibition-policy.ts', {'./policy': serverPolicy});

/** A made-up sheet of paper on a dark desk: no real picture is used in any test. */
const QUAD = [[60, 50], [340, 30], [360, 250], [80, 270]];
const photo = (desk = '#3a2f28', shapes = '') => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${desk}"/><polygon points="${QUAD.map(p => p.join()).join(' ')}" fill="#f6f4ee"/><circle cx="210" cy="150" r="45" fill="#d0483a"/><rect x="120" y="90" width="50" height="40" fill="#2f6fb0"/>${shapes}</svg>`)).webp({quality: 92}).toBuffer();
const raw = async bytes => {const {data, info} = await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject: true}); return {data, width: info.width, height: info.height};};

test('a sheet on a desk is found at its corners, and a photo without one is left uncut', async () => {
  const image = await raw(await photo()), found = findPaper(image);
  assert.equal(found.trust, 'sure');
  found.corners.forEach(([x, y], i) => assert.ok(Math.hypot(x * 400 - QUAD[i][0], y * 300 - QUAD[i][1]) < 9, `corner ${i}`));
  const flat = {data: Buffer.alloc(400 * 300 * 3, 235), width: 400, height: 300};
  assert.notEqual(findPaper(flat).trust, 'sure');
});
test('a quarter turn to the right moves the top left to the top right and swaps the sides', () => {
  const data = Buffer.alloc(6 * 4 * 3); data[0] = 255;
  const out = straighten({data, width: 6, height: 4}, null, 1);
  assert.deepEqual([out.width, out.height], [4, 6]); assert.equal(out.data[3 * 3], 255);
});
test('clearing a hazy page widens the gap between paper and ink', async () => {
  const hazy = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#b9b6b0"/>' + Array.from({length: 9}, (_, i) => `<rect x="40" y="${30 + i * 28}" width="320" height="6" fill="#8b8986"/>`).join('') + '</svg>')).png().toBuffer();
  const out = await raw(await render.look(hazy, {corners: null, turn: 0, clear: 1}, 400)), at = (x, y) => out.data[(y * out.width + x) * 3];
  assert.ok(at(200, 20) > 215, 'paper is light'); assert.ok(at(200, 20) - at(200, 33) > 90, 'ink stands out');
  assert.ok((await render.suggest(hazy)).clear > 0);
});
test('what the browser sends is checked: folded, tiny or outside corners and unknown values are refused', () => {
  const ok = {corners: [.1, .1, .9, .1, .9, .9, .1, .9], turn: 1, clear: 2};
  assert.deepEqual(policy.recipeOf(ok), ok);
  for (const bad of [null, {}, {...ok, turn: 4}, {...ok, clear: 3}, {...ok, corners: [.1, .1, .9, .9, .9, .1, .1, .9]}, {...ok, corners: [.1, .1, .9, .1, .1, .9, .9, .9]}, {...ok, corners: [.1, .1, .2, .1, .2, .2, .1, .2]}, {...ok, corners: [-1, 0, 1, 0, 1, 1, 0, 1]}, {...ok, corners: ['0', 0, 1, 0, 1, 1, 0, 1]}])
    assert.throws(() => policy.recipeOf(bad), policy.TidyInputError);
  for (const bad of [[], ['r1'], ['r1:a1', 'r1:a1'], ['r1:../x'], ['r1:a1', 'r1:a2']]) assert.throws(() => policy.keysOf(bad, 1), policy.TidyInputError);
});
test('only sure photos are ticked at first', () => {
  const cut = {corners: [0, 0, 1, 0, 1, 1, 0, 1], turn: 0, clear: 0};
  assert.equal(policy.pickedAtFirst({trust: 'sure', recipe: cut}), true); assert.equal(policy.pickedAtFirst({trust: 'check', recipe: cut}), false);
  assert.equal(policy.pickedAtFirst({trust: 'none', recipe: {...cut, corners: null, clear: 1}}), true); assert.equal(policy.pickedAtFirst({trust: 'none', recipe: policy.PLAIN}), false);
});

const GONE = Symbol('delete'), F = 'exhibition-assets/r1/a1/';
async function fixture(extra = {}) {
  const art = (id, more = {}) => ({id, status: 'approved', title: '바다', studentName: '하늘', displayPath: `exhibition-assets/r1/${id}/display.webp`, thumbnailPath: `exhibition-assets/r1/${id}/thumb.webp`, width: 400, height: 300, storedBytes: 1000, createdAt: '2026-04-02', ...more});
  const data = new Map(Object.entries({
    'exhibitions/r1': {ownerUid: 't1', classId: 'c1', status: 'open', title: '봄'}, 'exhibitions/r2': {ownerUid: 't2', classId: 'c1', status: 'open', title: '남의 방'}, 'exhibitions/r3': {ownerUid: 't1', classId: 'c1', status: 'draft', title: '준비 중'},
    'exhibitions/r1/artworks/a1': art('a1'), 'exhibitions/r1/artworks/v1': art('v1', {mediaType: 'video'}), 'exhibitions/r1/artworks/p1': art('p1', {status: 'pending'}),
    'exhibitions/r2/artworks/b1': art('b1'), 'exhibitions/r3/artworks/d1': art('d1'), 'exhibitionStorage/t1': {usedBytes: 5000, reservedBytes: 70, limitBytes: 1e9}, ...extra,
  }).map(([k, v]) => [k, structuredClone(v)]));
  const picture = await photo(), files = new Map([[F + 'display.webp', picture], [F + 'thumb.webp', picture]]), state = {failSave: false, beforeCommit: null};
  const ref = path => ({path, id: path.split('/').at(-1), get: async () => snap(path), collection: name => collection(path + '/' + name)});
  const snap = path => ({id: path.split('/').at(-1), ref: ref(path), exists: data.has(path), data: () => data.has(path) ? structuredClone(data.get(path)) : undefined});
  const collection = (path, filters = []) => ({where: (k, _op, v) => collection(path, [...filters, [k, v]]), get: async () => ({docs: [...data.keys()].filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(snap).filter(d => filters.every(([k, v]) => d.data()[k] === v))})});
  const db = {doc: ref, collection, getAll: async (...refs) => refs.map(r => snap(r.path)), runTransaction: async run => {
    state.beforeCommit?.(); const writes = [];
    const result = await run({get: async r => {assert.equal(writes.length, 0, 'reads come before writes'); return snap(r.path);}, set: (r, v) => writes.push([r.path, v, false]), update: (r, v) => writes.push([r.path, v, true])});
    for (const [path, value, merge] of writes) {const next = {...(merge ? data.get(path) : {}), ...value}; for (const k of Object.keys(next)) if (next[k] === GONE) delete next[k]; data.set(path, next);}
    return result;
  }};
  const bucket = {file: path => ({download: async () => {if (!files.has(path)) throw new Error('missing'); return [files.get(path)];}, save: async bytes => {if (state.failSave) throw new Error('storage'); files.set(path, bytes);}, delete: async () => {files.delete(path);}})};
  const server = load('./server.ts', {'node:crypto': crypto, '@/lib/server/admin': {db: () => db, bucket: () => bucket}, '@/lib/server/exhibition-policy': exhibitionPolicy, '@/lib/server/policy': serverPolicy, '@/lib/server/signed-urls': {stableReadUrl: async p => 'signed:' + p}, '@/lib/storage-cache': {FILE_CACHE_CONTROL: 'x'}, './policy': policy, './render.mjs': render, 'firebase-admin/firestore': {FieldValue: {delete: () => GONE}}});
  return {data, files, state, server, host: {ctx: {uid: 't1', role: 'teacher'}, classId: 'c1', className: '2반'}, art: () => data.get('exhibitions/r1/artworks/a1'), used: () => data.get('exhibitionStorage/t1').usedBytes};
}
const cut = {corners: [.15, .1667, .85, .1, .9, .8333, .2, .9], turn: 0, clear: 1};

test('the list holds only approved photos of the teacher’s own open rooms, and counts videos apart', async () => {
  const f = await fixture(), list = await f.server.list(f.host);
  assert.deepEqual(list.items.map(i => i.key), ['r1:a1']); assert.equal(list.videos, 1); assert.equal(JSON.stringify(list).includes('exhibition-assets'), false);
});
test('looking changes nothing; someone else’s, waiting and video works are refused', async () => {
  const f = await fixture(), before = structuredClone([...f.data]);
  const {items} = await f.server.scan(f.host, {keys: ['r1:a1', 'r2:b1', 'r1:p1', 'r1:v1', 'r3:d1']});
  assert.equal(items[0].trust, 'sure'); assert.match(items[0].after, /^data:image\/webp/); assert.ok(items.slice(1).every(i => i.error && !i.before));
  assert.match((await f.server.tryOut(f.host, {key: 'r1:a1', recipe: cut})).after, /^data:/);
  await assert.rejects(f.server.tryOut(f.host, {key: 'r2:b1', recipe: cut}), /찾을 수 없어요/);
  const done = await f.server.apply(f.host, {items: [{key: 'r2:b1', recipe: cut}]}); assert.equal(done.items[0].ok, false);
  assert.deepEqual([...f.data], before); assert.equal(f.files.size, 2);
});
test('tidying keeps the original, a second round starts from it again, and putting back restores everything', async () => {
  const f = await fixture(), start = f.art();
  assert.equal((await f.server.apply(f.host, {items: [{key: 'r1:a1', recipe: cut}]})).items[0].ok, true);
  const first = f.art(), size = p => f.files.get(p).length;
  assert.match(first.displayPath, /^exhibition-assets\/r1\/a1\/tidy-[0-9a-f]{12}\.webp$/); assert.equal(first.tidy.original.displayPath, start.displayPath); assert.ok(f.files.has(start.displayPath) && f.files.has(start.thumbnailPath));
  assert.equal(f.used(), 5000 + size(first.displayPath) + size(first.thumbnailPath)); assert.equal(f.data.get('exhibitionStorage/t1').reservedBytes, 70);
  assert.equal((await f.server.scan(f.host, {keys: ['r1:a1']})).items[0].trust, 'saved');
  await f.server.apply(f.host, {items: [{key: 'r1:a1', recipe: {...cut, turn: 1}}]});
  const second = f.art();
  assert.equal(second.tidy.original.displayPath, start.displayPath); assert.equal(f.files.has(first.displayPath), false); assert.equal(f.files.size, 4); assert.ok(second.height > second.width);
  assert.equal(f.used(), 5000 + size(second.displayPath) + size(second.thumbnailPath)); assert.equal(second.storedBytes, f.used() - 4000);
  assert.deepEqual(new Set(exhibitionPolicy.artworkPictures(second)), new Set(f.files.keys()));
  assert.equal((await f.server.restore(f.host, {keys: ['r1:a1']})).items[0].ok, true);
  assert.deepEqual(f.art(), start); assert.equal(f.used(), 5000); assert.deepEqual([...f.files.keys()], [start.displayPath, start.thumbnailPath]);
  await f.server.restore(f.host, {keys: ['r1:a1']}); assert.deepEqual(f.art(), start); assert.equal(f.files.size, 2);
});
test('an empty recipe on a tidied photo puts the original back', async () => {
  const f = await fixture(), start = f.art();
  await f.server.apply(f.host, {items: [{key: 'r1:a1', recipe: cut}]}); await f.server.apply(f.host, {items: [{key: 'r1:a1', recipe: policy.PLAIN}]});
  assert.deepEqual(f.art(), start); assert.equal(f.files.size, 2);
});
test('a full store, a replaced photo or a storage failure leaves the work as it was and no stray files', async () => {
  const full = await fixture({'exhibitionStorage/t1': {usedBytes: 1e15, reservedBytes: 0}}), was = full.art();
  assert.equal((await full.server.apply(full.host, {items: [{key: 'r1:a1', recipe: cut}]})).items[0].ok, false); assert.deepEqual(full.art(), was); assert.equal(full.files.size, 2);
  const swapped = await fixture(); swapped.state.beforeCommit = () => swapped.data.set('exhibitions/r1/artworks/a1', {...was, displayPath: 'exhibition-assets/r1/new/display.webp'});
  assert.match((await swapped.server.apply(swapped.host, {items: [{key: 'r1:a1', recipe: cut}]})).items[0].message, /바뀌었어요/); assert.equal(swapped.files.size, 2); assert.equal(swapped.art().tidy, undefined);
  const broken = await fixture(); broken.state.failSave = true;
  const error = console.error; console.error = () => {}; try {assert.equal((await broken.server.apply(broken.host, {items: [{key: 'r1:a1', recipe: cut}]})).items[0].ok, false);} finally {console.error = error;}
  assert.deepEqual(broken.art(), was); assert.equal(broken.files.size, 2);
});
test('a finished book still opens after its photo was tidied, but not after it was replaced', async () => {
  const data = {displayPath: F + 'tidy-0123456789ab.webp', status: 'approved', title: '바다', description: '', studentName: '하늘', studentId: 's1'};
  const source = fs.readFileSync(new URL('../class-artbook/source.ts', import.meta.url), 'utf8'), line = source.split('\n').find(l => l.includes('String(data.displayPath) !== item.sourcePath'));
  const changed = new Function('data', 'item', line.trim() + '\nreturn "";');
  assert.equal(changed(data, {sourcePath: F + 'display.webp'}), ''); assert.notEqual(changed(data, {sourcePath: 'exhibition-assets/r1/a2/display.webp'}), '');
});
test('replacing or removing a work lists every picture file, originals included', () => {
  for (const file of ['exhibitions.ts', 'homework-sync.ts']) assert.match(fs.readFileSync(new URL('../../lib/server/' + file, import.meta.url), 'utf8'), /artworkPictures\(old\)/);
});
