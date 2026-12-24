// Standalone runner: node src/modules/berry-account/run-tests.mjs
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const url = code => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(code, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText).toString('base64');
await import(url(read('./policy.test.ts').replace("'./policy'", JSON.stringify(url(read('./policy.ts'))))));

// Safety guard: account deletion may only touch Berry's own access records, never a class, a student or a file.
const server = read('./server.ts');
for (const match of server.matchAll(/(?:db\(\)\.(?:doc|collection))\((['`])([^'`$]+)/g)) {
  if (!/^(accountDeletionRequests|berryReports|berryGrants|berryClients\/|berryAppCodes|berryAppSessions|adminAudit)/.test(match[2])) throw new Error(`berry-account: unexpected Firestore path "${match[2]}"`);
}
if (/bucket\(\)|recursiveDelete|deleteUser/.test(server)) throw new Error('berry-account: must not delete files, trees or sign-in accounts');
console.log('berry account isolation guard passed');
