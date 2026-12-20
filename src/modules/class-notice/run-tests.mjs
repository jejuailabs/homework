// Standalone runner: node src/modules/class-notice/run-tests.mjs
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const compile = path => ts.transpileModule(read(path), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
await import(url(compile('./policy.test.ts').replace("'./policy'", JSON.stringify(url(compile('./policy.ts'))))));

// The parent page is public: its server part must go through familySees and must never read students or confirmations.
const family = read('./family-server.ts');
if (!/familySees\(/.test(family)) throw new Error('family-server.ts: every notice must pass familySees');
if (/students|classNoticeReads|targetStudentIds/.test(family)) throw new Error('family-server.ts: student data must not reach the parent link');
