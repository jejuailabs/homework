// Standalone runner: node src/modules/class-apps/run-tests.mjs
import ts from 'typescript';
import {existsSync, readFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const compile = path => ts.transpileModule(read(path), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const tools = url(compile('../../lib/tool-catalog.ts')), catalog = url(compile('./catalog.ts').replace("'@/lib/tool-catalog'", JSON.stringify(tools)));
await import(url(compile('./catalog.test.ts').replace("'./catalog'", JSON.stringify(catalog))));

// Every card opens a page that exists.
const {CLASS_APPS, DESK_TOOLS} = await import(catalog);
for (const app of [...CLASS_APPS, ...DESK_TOOLS]) {
  const page = app.href.replace('/teacher/', ''), places = [page, page.replace(/^tools\/.*/, 'tools/[toolId]')].map(path => `../../app/teacher/${path}/page.tsx`);
  if (!places.some(path => existsSync(new URL(path, import.meta.url)))) throw new Error(`${app.name}: no page at ${app.href}`);
}
