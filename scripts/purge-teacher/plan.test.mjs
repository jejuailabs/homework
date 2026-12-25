import test from 'node:test';
import assert from 'node:assert/strict';
import {idPieces, planDocs, planFiles} from './plan.mjs';

const A = 'teacherAAAAAAAAAAAA', B = 'teacherBBBBBBBBBBBB', CA = 'classAAAAAAAAAAAAAA', CB = 'classBBBBBBBBBBBBBB', SA = 'studentAAAAAAAAAAAA', SB = 'studentBBBBBBBBBBBB', T = 'taskAAAAAAAAAAAAAAA', RB = 'roomBBBBBBBBBBBBBBB';
const doc = (path, data = {}) => ({path, data});
const docs = [
  doc(`users/${A}`, {role: 'teacher'}), doc(`users/${B}`, {role: 'teacher'}), doc('users/loginSA00000', {role: 'student', classId: CA}), doc('users/loginSB00000', {role: 'student', classId: CB}),
  doc(`classes/${CA}`, {ownerUid: A}), doc(`classes/${CB}`, {ownerUid: B}),
  doc(`classes/${CA}/students/${SA}`, {authUid: 'loginSA00000'}), doc(`classes/${CB}/students/${SB}`, {authUid: 'loginSB00000'}),
  doc(`assignments/${T}`, {classId: CA, ownerUid: A}), doc(`submissions/${T}_${SA}`, {file: 'submissions/x/one.jpg'}), doc(`submissions/${T}_${SA}/attempts/1`),
  doc('mySpace/loginSA00000', {}), doc('mySpace/loginSB00000', {}), doc(`teacherNotebooks/${A}/entries/e1`), doc(`teacherNotebooks/${B}/entries/e1`),
  doc(`exhibitions/${RB}`, {ownerUid: B, guests: [CA]}), doc(`exhibitions/${RB}/comments/c1`, {uid: A}),
  doc(`exhibitions/${RB}/guests/${A}`), doc('cardSets/copied000000000', {ownerUid: B, sourceOwner: A}), doc('adminAudit/x', {actorUid: A}), doc('blog/p', {title: 'x'}),
];
const plan = planDocs(A, docs), owned = path => plan.owned.has(path);

test('everything the teacher and their students own is found', () => {
  for (const path of [`users/${A}`, 'users/loginSA00000', `classes/${CA}`, `classes/${CA}/students/${SA}`, `assignments/${T}`, `submissions/${T}_${SA}`, `submissions/${T}_${SA}/attempts/1`, 'mySpace/loginSA00000', `teacherNotebooks/${A}/entries/e1`]) assert.ok(owned(path), path);
});
test('nothing of another teacher, their class or students is touched', () => {
  for (const {path} of docs) if (path.includes('BBBB') || path.includes('SB0000')) assert.ok(!owned(path), path);
  assert.deepEqual(plan.accounts.sort(), ['loginSA00000', A].sort());
});
test('mixed documents go to a person, operator records and unrelated ones stay silent', () => {
  assert.deepEqual(plan.review.map(item => item.path).sort(), ['cardSets/copied000000000', `exhibitions/${RB}`, `exhibitions/${RB}/comments/c1`, `exhibitions/${RB}/guests/${A}`].sort());
  assert.ok(!owned('adminAudit/x') && !owned('blog/p') && !owned('cardSets/copied000000000'));
});
test('files: by folder id or by reference, never one that a kept document uses', () => {
  const files = [`materials/${A}/u1/file`, 'submissions/x/one.jpg', `materials/${B}/u1/file`, `shared/${CA}/pic.webp`, 'blog/cover.png'].map(path => ({path, store: 'firebase'}));
  const result = planFiles(plan, [...docs, doc('cardSets/b2', {ownerUid: B, image: `shared/${CA}/pic.webp`})], files);
  assert.deepEqual(result.remove.map(file => file.path), [`materials/${A}/u1/file`, 'submissions/x/one.jpg']);
  assert.deepEqual(result.review.map(file => file.path), [`shared/${CA}/pic.webp`]);
});
test('ids that contain an underscore are still recognised', () => assert.ok(idPieces('abc_def_ghi').has('abc_def')));
