// Standalone runner: node src/modules/coloring/run-tests.mjs
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
/** Compiles one file with the modules it imports already turned into addresses. */
const compile = (path, links = {}) => {
  let code = ts.transpileModule(read(path), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
  for (const [name, to] of Object.entries(links)) code = code.replaceAll(`'${name}'`, JSON.stringify(to));
  return url(code);
};
const storage = url(`export default ${read('../../data/coloring-book-storage.json')}`);
const size = compile('./engine/size.ts'), paints = compile('./engine/paints.ts'), cut = compile('./cut.ts'), flat = compile('./flat.ts', {'./cut': cut}), book = compile('./book.ts', {'@/data/coloring-book-storage.json': storage});
const drops = compile('./engine/drops.ts', {'./paints': paints, './size': size});
await import(compile('./policy.test.ts', {'./policy': compile('./policy.ts')}));
await import(compile('./sheet.test.ts', {'./cut': cut, './flat': flat, './engine/drops': drops, './engine/paints': paints, './book': book}));

// What the server must keep true, whatever else changes in it.
const server = read('./server.ts');
if (!/data\.ownerUid !== uid/.test(server)) throw new Error('server.ts: a class opens only for its own teacher');
if (!/task\.classId !== ctx\.classId/.test(server)) throw new Error('server.ts: a pupil opens only their own class colorings');
if (/stableReadUrl\((?:work|task)\.photo|photo: await stableReadUrl/.test(server)) throw new Error('server.ts: the teacher photo is never handed to a pupil');
for (const screen of ['./teacher.tsx', './task.tsx', './student.tsx']) if (/\d+\s*원(?![가-힣])|결제|구매/.test(read(screen))) throw new Error(`${screen}: no prices on the screen`);
