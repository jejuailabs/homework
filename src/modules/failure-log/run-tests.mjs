// Standalone runner: node src/modules/failure-log/run-tests.mjs
import ts from 'typescript';
import {readFileSync, readdirSync} from 'node:fs';
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const policy = url(compile('./policy.ts'));
await import(url(compile('./policy.test.ts').replace("'./policy'", JSON.stringify(policy))));

// Privacy guard: the log never carries file names, file content or the typed login code.
for (const name of readdirSync(new URL('.', import.meta.url)).filter(n => /\.(ts|tsx)$/.test(n) && !n.endsWith('.test.ts'))) {
  const code = readFileSync(new URL('./' + name, import.meta.url), 'utf8');
  if (/fileName|file_name|\bentered_?code\b/i.test(code)) throw new Error(`${name}: must not store file names or login codes`);
  if (name !== 'server.ts' && /server-only|@\/lib\/server|data-store\/pg/.test(code)) throw new Error(`${name}: browser file imports server code`);
  if (/bucket\(\)|firebase-admin\/storage/.test(code)) throw new Error(`${name}: must not use Storage`);
}
// The login screen sends the step and error only, never the code the student typed.
const login = readFileSync(new URL('../../components/login-screen.tsx', import.meta.url), 'utf8');
const reportCall = /function reportLogin[^\n]*/.exec(login)?.[0] ?? '';
if (!reportCall || /\bcode:code\b|code\.trim|customToken|idToken/.test(reportCall)) throw new Error('login-screen: failure report must not include the entered code or tokens');
console.log('failure-log privacy guard passed');
