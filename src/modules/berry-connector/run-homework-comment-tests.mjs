// node src/modules/berry-connector/run-homework-comment-tests.mjs
// Runs the real drafting code against an in-memory store and a fake model: what is stored, reused, retried and left out.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const store = new Map(), metered = [];
const ref = path => ({path, get: async () => ({data: () => store.get(path)}), set: async value => {store.set(path, structuredClone(value));}});
const picture = await sharp({create: {width: 40, height: 30, channels: 3, background: '#fff'}}).png().toBuffer();
globalThis.__comments = {
  db: () => ({doc: ref, getAll: (...refs) => Promise.all(refs.map(item => item.get()))}),
  bucket: () => ({file: path => ({download: async () => [path === 'broken' ? Buffer.from('not a photo') : picture]})}),
  runMeteredAi: async (uid, tool, model, print, run, classId) => {const row = {uid, tool, classId}; metered.push(row); return run(usage => {row.usage = usage;});},
};
const stub = names => url(`export const {${names}} = globalThis.__comments;`);
const errors = url("export class ApiError extends Error {constructor(status, text, code) {super(text); this.status = status; this.code = code;}}");
const aiPolicy = url(`import {ApiError} from ${JSON.stringify(errors)}; export const providerFailure = status => new ApiError(503, 'provider ' + status, 'AI_UNAVAILABLE'); export const readBoundedJson = response => response.json(); export const completedAiText = payload => payload.text;`);
const code = Object.entries({"'sharp'": import.meta.resolve('sharp'), "'./admin'": stub('db, bucket'), "'./ai'": stub('runMeteredAi'), "'./ai-policy'": aiPolicy, "'./policy'": errors, "'./homework-comments-policy'": url(compile('../../lib/server/homework-comments-policy.ts'))})
  .reduce((text, [name, target]) => text.replace(name, JSON.stringify(target)), compile('../../lib/server/homework-comments.ts').replace("import 'server-only';", ''));
const {draftHomeworkComments, saveCommentText} = await import(url(code));

const task = {id: 't1', classId: 'c1', title: '일기', description: '', grade: '3'}, row = (n, extra = {}) => ({studentId: `s${n}`, attemptId: `a${n}`, text: `글 ${n}`, uploads: [], ...extra});
let calls = [], reply = () => ({status: 200});
const realFetch = globalThis.fetch;
globalThis.fetch = async (address, init) => {
  assert.equal(String(address), 'https://api.openai.com/v1/responses');
  const body = JSON.parse(init.body), material = JSON.parse(body.input[0].content[0].text); calls.push({material, body});
  const {status} = reply(material);
  return status === 200 ? Response.json({text: JSON.stringify({status: 'ok', reading: material.pupil_text, comment: `${material.pupil_text} 잘 썼어요.`}), usage: {input_tokens: 100, output_tokens: 10}}) : new Response('', {status});
};
try {
  // Text and photos are drafted per pupil, stored under the exact attempt and billed as one record for the class.
  let batch = await draftHomeworkComments('u1', task, [row(1), row(2, {text: '', uploads: [{path: 'ok', contentType: 'image/png'}]}), row(3, {text: '', uploads: [{path: 'broken', contentType: 'image/jpeg'}]})]);
  assert.equal(batch.drafts.get('s1').comment, '글 1 잘 썼어요.');
  assert.match(calls.find(call => call.material.photos === 1).body.input[0].content[1].image_url, /^data:image\/jpeg;base64,/);
  assert.equal(batch.drafts.get('s3').status, 'unreadable', 'a photo that cannot be opened goes to the teacher');
  assert.equal(calls.length, 2, 'and is not sent to the model');
  assert.ok(store.has('submissions/t1_s1/commentDrafts/a1'));
  assert.deepEqual([metered.length, metered[0].classId, metered[0].usage.usage.input_tokens], [1, 'c1', 200]);

  // Asking again costs nothing; a changed submission or another instruction is written anew.
  calls = []; batch = await draftHomeworkComments('u1', task, [row(1)]);
  assert.equal(calls.length + metered.length, 1); assert.equal(batch.made, 0);
  await draftHomeworkComments('u1', task, [row(1, {attemptId: 'a1b'})]); assert.equal(calls.length, 1);
  await draftHomeworkComments('u1', task, [row(1)], '더 짧게'); assert.equal(calls.length, 2);

  // The teacher's wording replaces one draft and survives the next card.
  await saveCommentText('u1', 't1', row(1), '선생님이 고친 말');
  calls = []; batch = await draftHomeworkComments('u1', task, [row(1)]);
  assert.equal(batch.drafts.get('s1').comment, '선생님이 고친 말'); assert.equal(calls.length, 0);

  // One failing pupil never blocks the class, and is not stored as an answer; when everyone fails the reason is told.
  reply = material => ({status: material.pupil_text === '글 5' ? 500 : 200});
  batch = await draftHomeworkComments('u1', task, [row(4), row(5)]);
  assert.deepEqual([batch.drafts.has('s4'), batch.failed, batch.pending], [true, ['s5'], 0]);
  assert.ok(!store.has('submissions/t1_s5/commentDrafts/a5'));
  await assert.rejects(draftHomeworkComments('u1', task, [row(5)]), /provider 500/);

  // Past the clock the rest is left for the next call, and that call finishes it.
  reply = () => ({status: 200});
  const realNow = Date.now; let skew = 0; Date.now = () => realNow() + skew;
  const crowd = Array.from({length: 30}, (_, index) => row(100 + index));
  reply = () => {skew = 10_000; return {status: 200};};
  batch = await draftHomeworkComments('u1', task, crowd);
  assert.ok(batch.pending > 0 && batch.made > 0 && batch.made + batch.pending === 30, `${batch.made} made, ${batch.pending} left`);
  Date.now = realNow; reply = () => ({status: 200});
  const kept = batch.made; calls = []; batch = await draftHomeworkComments('u1', task, crowd);
  assert.deepEqual([batch.drafts.size, batch.pending, calls.length], [30, 0, 30 - kept]);
} finally {globalThis.fetch = realFetch;}
console.log('homework comment drafting tests ok');
