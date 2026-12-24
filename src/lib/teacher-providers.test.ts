import assert from 'node:assert/strict';
import {teacherSignInAllowed} from './teacher-providers';
assert.equal(teacherSignInAllowed(true, ['google.com'], false), true);
assert.equal(teacherSignInAllowed(true, ['apple.com'], false), false, 'Apple stays closed until it is switched on');
assert.equal(teacherSignInAllowed(true, ['apple.com'], true), true);
assert.equal(teacherSignInAllowed(false, ['google.com', 'apple.com'], true), false);
assert.equal(teacherSignInAllowed(true, ['password'], true), false);
console.log('teacher provider tests passed');
