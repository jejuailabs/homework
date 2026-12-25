import assert from 'node:assert/strict';
import {dueDate, isBerryClient, reportLimits, validateDeletion, validateReport} from './policy';

assert.equal(validateDeletion({scope: 'berry', confirm: true}), 'berry');
assert.equal(validateDeletion({scope: 'all', confirm: true}), 'all');
for (const bad of [{}, {scope: 'all'}, {scope: 'all', confirm: 'true'}, {confirm: true}, {scope: 'class', confirm: true}]) assert.equal(validateDeletion(bad), null, JSON.stringify(bad));

assert.deepEqual(validateReport({reason: 'wrong', answer: ' 답 ', uid: 'x'}), {reason: 'wrong', answer: '답', question: '', note: ''});
assert.equal(validateReport({reason: 'wrong', answer: 'a'.repeat(9000)})!.answer.length, reportLimits.answer);
for (const bad of [{}, {reason: 'wrong'}, {reason: 'nope', answer: 'x'}, {reason: 'wrong', answer: 3}]) assert.equal(validateReport(bad), null, JSON.stringify(bad));

assert.equal(dueDate(Date.parse('2026-12-24T00:00:00Z')), '2027-01-03T00:00:00.000Z');
assert.equal(isBerryClient(['https://brain.example.run.app/connections/ourclass/callback'], 'https://brain.example.run.app'), true);
assert.equal(isBerryClient(['https://claude.ai/cb', 'not a url'], 'https://brain.example.run.app'), false);
assert.equal(isBerryClient(['https://claude.ai/cb'], ''), false);
console.log('berry account policy tests passed');
