// Standalone runner: node src/modules/rolling-paper/run-tests.mjs
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const compile = path => ts.transpileModule(read(path), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
await import(url(compile('./policy.test.ts').replace("'./policy'", JSON.stringify(url(compile('./policy.ts'))))));

// A student must never receive who wrote an anonymous note, nor anyone's notes before the paper is revealed.
const server = read('./server.ts');
if (!/receivedView\(/.test(server)) throw new Error('server.ts: a pupil reads received notes only through receivedView');
if (!/const received = row\.status === 'revealed'\s*\?\s*receivedView\(/.test(server)) throw new Error('server.ts: received notes stay closed until the teacher reveals the paper');
