import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPicture, processBook} from './processor.mjs';
import {spineWidth} from './render.mjs';
// Runs that must end before any page is drawn. Drawing itself is checked with a real browser when the container is built.
function world(doc, snapshot) {
  const state = {doc, deleted: []};
  const db = {doc: () => ({get: async () => ({exists: !!state.doc})}), runTransaction: run => run({get: async () => ({data: () => state.doc && {...state.doc}}), update: (_, patch) => Object.assign(state.doc, patch)})};
  const bucket = {file: path => ({delete: async () => {state.deleted.push(path);}, download: async () => {if (snapshot instanceof Error) throw snapshot; snapshot?.(state); return [Buffer.from('{"book":{"kind":"student","sections":[{"works":[]}]},"formats":["ebook"]}')];}})};
  return {state, tools: {db, bucket, chrome: 'none', fontFolder: '.', budget: -1}};
}
const doc = patch => ({ownerUid: 'u', version: 2, status: 'queued', ...patch});
test('old versions and finished books are left alone; a running one is not started twice', async () => {
  for (const patch of [{version: 3}, {status: 'ready'}, {status: 'failed'}]) assert.equal(await processBook(world(doc(patch)).tools, 'j', 2), 'skipped');
  await assert.rejects(processBook(world(doc({status: 'working', leaseUntil: Date.now() + 60_000})).tools, 'j', 2), e => e.code === 'BOOK_BUSY' && e.retryable);
});
test('unknown trouble is tried again, then handed to the teacher', async () => {
  const w = world(doc(), Error('storage'));
  await assert.rejects(processBook(w.tools, 'j', 2), e => e.retryable); assert.equal(w.state.doc.status, 'queued');
  w.state.doc.attempts = 3;
  assert.equal(await processBook(w.tools, 'j', 2), 'failed'); assert.equal(w.state.doc.error, 'BOOK_FAILED');
});
test('a deleted book stops the run and leaves no files', async () => {
  const w = world(doc(), state => {state.doc = undefined;});
  assert.equal(await processBook(w.tools, 'j', 2), 'superseded'); assert.ok(w.state.deleted.includes('class-artbooks/books/u/j/snapshot.json')); assert.ok(w.state.deleted.includes('class-artbooks/books/u/j/ebook.pdf'));
});
test('pictures come only from the two picture stores', async () => {
  for (const src of ['http://storage.googleapis.com/a', 'https://evil.example/a', 'https://storage.googleapis.com.evil.example/a']) await assert.rejects(loadPicture({src}, () => assert.fail('fetched')), e => e.missing);
  assert.equal((await loadPicture({src: 'https://x.r2.cloudflarestorage.com/a'}, async () => new Response('ok'))).toString(), 'ok');
  await assert.rejects(loadPicture({src: 'https://storage.googleapis.com/a'}, async () => new Response('', {status: 503})), e => !e.missing);
});
test('spine', () => {assert.equal(spineWidth(430), 23.5); assert.equal(spineWidth(10), 3);});
