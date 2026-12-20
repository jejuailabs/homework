// node src/modules/class-notice/run-server-tests.mjs
// Runs the real handlers against an in-memory Firestore: who may read, write and confirm, and what the parent link shows.
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {readFileSync} from 'node:fs';

const store = new Map(), clone = value => value === undefined ? undefined : structuredClone(value);
const at = (data, key) => key.split('.').reduce((value, part) => value?.[part], data);
const INC = Symbol.for('inc');
const apply = (before, patch) => Object.fromEntries(Object.entries({...before, ...patch}).map(([key, value]) => [key, value && value[INC] ? (before?.[key] ?? 0) + value[INC] : clone(value)]));
const snap = ref => {const data = clone(store.get(ref.path)); return {id: ref.id, ref, exists: !!data, data: () => data};};
const doc = path => ({path, id: path.split('/').at(-1), get: async () => snap(doc(path)),
  set: async (data, options) => {store.set(path, apply(options?.merge ? store.get(path) : undefined, data));},
  create: async data => {if (store.has(path)) throw Object.assign(new Error('exists'), {code: 6}); store.set(path, apply(undefined, data));},
  update: async data => {if (!store.has(path)) throw new Error('missing ' + path); store.set(path, apply(store.get(path), data));}, delete: async () => {store.delete(path);}});
const OPS = {'==': (a, b) => a === b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, in: (a, b) => b.includes(a)};
const query = (path, filters = []) => ({doc: id => doc(`${path}/${id}`), where: (key, op, value) => query(path, [...filters, [key, op, value]]), select: () => query(path, filters),
  get: async () => ({docs: [...store.keys()].filter(key => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/')).map(key => snap(doc(key))).filter(row => filters.every(([key, op, value]) => OPS[op](at(row.data(), key), value)))})});
const db = {doc, collection: query, getAll: async (...refs) => refs.map(snap), runTransaction: async run => {
  const writes = [], later = method => (ref, ...args) => {writes.push(() => ref[method](...args));};
  const result = await run({get: async ref => snap(ref), set: later('set'), create: later('create'), update: later('update'), delete: later('delete')});
  for (const write of writes) await write();
  return result;
}};
class ApiError extends Error {constructor(status, text, code = 'INVALID_REQUEST') {super(text); this.status = status; this.code = code;}}
const people = {
  teacher: {uid: 'admin1', role: 'admin'}, other: {uid: 'admin2', role: 'admin'}, plain: {uid: 't3', role: 'teacher'},
  s1: {uid: 'u1', role: 'student', classId: 'c1', studentId: 's1'}, s2: {uid: 'u2', role: 'student', classId: 'c1', studentId: 's2'}, s9: {uid: 'u9', role: 'student', classId: 'c3', studentId: 's9'},
};
globalThis.__notice = {
  db: () => db, ApiError, derivedServerKey: () => Buffer.alloc(32, 7), FieldValue: {increment: n => ({[INC]: n})}, Timestamp: {fromMillis: ms => ms},
  assertOrigin: () => {}, getContext: async request => people[request.headers.get('x-who')],
  id: value => {if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new ApiError(400, 'id'); return value;}, text: value => value,
  attachmentInfo: async (uid, ids) => ids.map(id => {if (id !== 'file' + uid) throw new ApiError(404, '첨부 파일을 찾을 수 없어요.'); return {id, name: '안내.pdf', kind: 'pdf', size: 10};}),
  downloadUrl: async (uid, id) => `https://files.test/${uid}/${id}`,
  getTimetable: async () => ({slots: [{day: 1, period: 1, subject: '국어'}, {day: 2, period: 1, subject: '국어'}, {day: 3, period: 1, subject: '국어'}, {day: 4, period: 1, subject: '국어'}, {day: 5, period: 1, subject: '국어', classId: 'c1'}, {day: 1, period: 2, subject: '남의 반', classId: 'c2'}]}),
  listCalendar: async () => ({events: []}), workspaceOpenForUid: async uid => uid === 'admin1', WorkspaceError: class extends Error {}, weekKeyOf: () => 'w',
  NextResponse: {json: (value, init) => Response.json(value, init), redirect: (url, init) => new Response(null, {...init, headers: {...init.headers, Location: url}})},
};
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const policy = url(ts.transpileModule(readFileSync(new URL('./policy.ts', import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText);
const load = (name, links) => {
  const code = ts.transpileModule(readFileSync(new URL(name, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
  return url(code.replace(/import \{([^}]*)\} from '(@\/[^']+|next\/server|firebase-admin\/firestore)';/g, (_, names) => `const {${names.replaceAll(' as ', ': ')}} = globalThis.__notice;`).replace("import 'server-only';", '').replace(/from '(\.\/[a-z-]+)'/g, (_, file) => `from ${JSON.stringify(file === './policy' ? policy : links[file])}`));
};
const access = load('./access.ts', {}), share = load('./share.ts', {}), links = {'./access': access, './share': share};
const {handleClassNotice} = await import(load('./server.ts', links)), {familyNotices, familyFile} = await import(load('./family-server.ts', links));

const call = async (who, method, path, body) => {
  const response = await handleClassNotice(new Request(`https://our.test/api/class-notice/${path}`, {method, headers: {'x-who': who}, ...(body ? {body: JSON.stringify(body)} : {})}), path.split('?')[0].split('/'));
  return {status: response.status, location: response.headers.get('Location'), data: await response.json().catch(() => null)};
};
const family = async token => {const response = await familyNotices(new Request('https://our.test/x'), token); return {status: response.status, headers: response.headers, data: await response.json()};};
const reset = () => {
  store.clear();
  store.set('platformRoles/admin1', {role: 'admin'}); store.set('platformRoles/admin2', {role: 'admin'});
  store.set('classes/c1', {ownerUid: 'admin1', name: '3학년 2반'}); store.set('classes/c2', {ownerUid: 'admin2', name: '남의 반'}); store.set('classes/c3', {ownerUid: 't3', name: '안 열린 반'});
  store.set('classes/c1/students/s1', {number: 1, name: '가나다'}); store.set('classes/c1/students/s2', {number: 2, name: '라마바'}); store.set('classes/c1/students/s3', {number: 3, name: '전학생', disabled: true});
};
const post = (extra = {}) => call('teacher', 'POST', 'notices', {classId: 'c1', items: [{kind: 'supply', text: '색연필'}], requestId: crypto.randomUUID(), ...extra});

test('알림장 서버: 쓰고, 학생이 확인하고, 선생님이 안 본 학생만 본다', async () => {
  reset();
  const made = await post();
  assert.equal(made.status, 201);
  let mine = await call('s1', 'GET', 'student');
  assert.equal(mine.data.notices[0].confirmed, false);
  assert.doesNotMatch(JSON.stringify(mine.data), /ownerUid|targetStudentIds|가나다/);
  assert.equal((await call('s1', 'POST', `student/${made.data.id}/confirm`, {})).status, 200);
  assert.equal((await call('s1', 'GET', 'student')).data.notices[0].confirmed, true);
  const list = (await call('teacher', 'GET', 'classes/c1')).data;
  assert.deepEqual(list.notices[0].reads, {total: 2, read: 1, unread: ['s2']});
  assert.equal(list.notices[0].ownerUid, undefined);
});
test('알림장 서버: 두 번 눌러도 하나, 오래된 화면의 수정은 막고, 다시 확인받기는 확인을 되돌린다', async () => {
  reset();
  const requestId = crypto.randomUUID(), first = await post({requestId}), second = await post({requestId});
  assert.equal(first.data.id, second.data.id); assert.equal(second.data.created, false);
  const id = first.data.id;
  await call('s1', 'POST', `student/${id}/confirm`, {});
  await new Promise(resolve => setTimeout(resolve, 3));
  assert.equal((await call('teacher', 'PATCH', `notices/${id}`, {version: 1, items: [{text: '풀'}], recheck: true})).status, 200);
  assert.equal((await call('teacher', 'PATCH', `notices/${id}`, {version: 1, items: [{text: '가위'}]})).status, 409);
  const row = (await call('s1', 'GET', 'student')).data.notices[0];
  assert.deepEqual([row.items[0].text, row.edited, row.confirmed], ['풀', true, false]);
  assert.equal((await call('teacher', 'DELETE', `notices/${id}`)).status, 200);
  assert.equal((await call('s1', 'GET', 'student')).data.notices.length, 0);
  assert.equal((await call('s1', 'POST', `student/${id}/confirm`, {})).status, 404);
});
test('알림장 서버: 예약 전과 남의 알림장은 학생에게 없는 것과 같다', async () => {
  reset();
  const later = await post({publishAt: new Date(Date.now() + 3_600_000).toISOString(), fileIds: ['fileadmin1']}), one = await post({targetStudentIds: ['s2'], fileIds: ['fileadmin1']});
  assert.equal((await call('s1', 'GET', 'student')).data.notices.length, 0);
  assert.equal((await call('s2', 'GET', 'student')).data.notices.length, 1);
  for (const id of [later.data.id, one.data.id]) {
    assert.equal((await call('s1', 'POST', `student/${id}/confirm`, {})).status, 404);
    assert.equal((await call('s1', 'GET', `files/${id}/fileadmin1`)).status, 404);
  }
  assert.equal((await call('s2', 'GET', `files/${one.data.id}/fileadmin1`)).location, 'https://files.test/admin1/fileadmin1');
  assert.equal((await call('s2', 'GET', `files/${one.data.id}/fileadmin2`)).status, 404);
});
test('알림장 서버: 다른 선생님, 열리지 않은 선생님, 학생은 손댈 수 없다', async () => {
  reset();
  const id = (await post()).data.id;
  assert.equal((await call('other', 'GET', 'classes/c1')).status, 404);
  for (const method of ['PATCH', 'DELETE']) assert.equal((await call('other', method, `notices/${id}`, method === 'PATCH' ? {items: [{text: 'x'}]} : undefined)).status, 404);
  assert.equal((await call('other', 'POST', 'classes/c1/share', {})).status, 404);
  assert.deepEqual((await call('plain', 'GET', 'status')).data, {available: false});
  assert.equal((await call('plain', 'POST', 'notices', {classId: 'c3', items: [{text: 'x'}]})).status, 403);
  assert.deepEqual((await call('s9', 'GET', 'student')).data.available, false);
  for (const [method, path] of [['GET', 'classes/c1'], ['POST', 'notices'], ['DELETE', `notices/${id}`], ['POST', 'classes/c1/share']]) assert.equal((await call('s1', method, path, method === 'POST' ? {} : undefined)).status, 404);
  assert.equal((await post({fileIds: ['fileadmin2']})).status, 404);
  assert.equal((await post({targetStudentIds: ['s9']})).status, 400);
  assert.equal((await post({targetStudentIds: []})).status, 400);
});
test('알림장 서버: 학부모 링크는 반 전체 알림장만, 닫거나 바꾸면 바로 막힌다', async () => {
  reset();
  const all = await post({fileIds: ['fileadmin1']}), one = await post({targetStudentIds: ['s2'], items: [{text: '한 학생에게만'}], fileIds: ['fileadmin1']});
  await post({publishAt: new Date(Date.now() + 3_600_000).toISOString(), items: [{text: '아직'}]});
  const made = (await call('teacher', 'POST', 'classes/c1/share', {days: 30})).data.share, token = made.path.split('/').at(-1);
  assert.doesNotMatch(JSON.stringify([...store]), new RegExp(token), '링크 원문은 저장하지 않는다');
  assert.equal((await call('teacher', 'GET', 'classes/c1')).data.share.path, made.path, '다시 열어도 같은 QR');
  const seen = await family(token);
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.data.notices.map(row => row.id), [all.data.id]);
  assert.doesNotMatch(JSON.stringify(seen.data), /가나다|라마바|한 학생에게만|아직|admin1(?!")|ownerUid|target/);
  assert.match(seen.headers.get('X-Robots-Tag'), /noindex/);
  const file = async (noticeId, fileId) => (await familyFile(new Request('https://our.test/x'), token, noticeId, fileId)).status;
  assert.deepEqual([await file(all.data.id, 'fileadmin1'), await file(one.data.id, 'fileadmin1'), await file(all.data.id, 'other')], [302, 404, 404]);
  const next = (await call('teacher', 'POST', 'classes/c1/share', {days: 30})).data.share.path.split('/').at(-1);
  assert.equal((await family(token)).status, 404); assert.equal((await family(next)).status, 200);
  await call('teacher', 'DELETE', 'classes/c1/share');
  assert.equal((await family(next)).status, 404);
  assert.equal((await call('teacher', 'GET', 'classes/c1')).data.share, null);
});
test('알림장 서버: 학급 주인이 바뀌면 링크가 닫히고, 틀린 링크를 되풀이하면 잠시 막는다', async () => {
  reset();
  const token = (await call('teacher', 'POST', 'classes/c1/share', {})).data.share.path.split('/').at(-1);
  store.set('classes/c1', {ownerUid: 'admin2', name: '3학년 2반'});
  assert.equal((await family(token)).status, 404);
  for (let i = 0; i < 30; i++) await family('x');
  assert.equal((await family('x')).status, 429);
});
test('알림장 서버: 불러오기 후보는 내 학급 숙제와 내 시간표만', async () => {
  reset();
  const task = (id, extra) => store.set(`assignments/${id}`, {ownerUid: 'admin1', classId: 'c1', title: id, createdAt: new Date().toISOString(), dueAt: null, targetStudentIds: ['s1', 's2'], ...extra});
  task('mine'); task('foreign', {ownerUid: 'admin2'}); task('elsewhere', {classId: 'c2'}); task('hidden', {visibility: 'hidden'});
  const rows = (await call('teacher', 'GET', 'classes/c1/suggestions')).data.suggestions;
  assert.deepEqual(rows.filter(row => row.group === 'homework').map(row => row.item.assignmentId), ['mine']);
  assert.ok(rows.some(row => row.group === 'timetable') && !JSON.stringify(rows).includes('남의 반'));
});
