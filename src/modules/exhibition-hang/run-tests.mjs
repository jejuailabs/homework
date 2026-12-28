import fs from 'node:fs';
import ts from 'typescript';
const compile = filename => ts.transpileModule(fs.readFileSync(new URL(filename, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const matching = moduleUrl(compile('../../lib/artwork-student-matching.ts')), metadata = moduleUrl(compile('../../lib/exhibition-metadata.ts'));
const policy = moduleUrl(compile('./policy.ts').replace("'../../lib/artwork-student-matching'", JSON.stringify(matching)).replace("'../../lib/exhibition-metadata'", JSON.stringify(metadata)));
await import(moduleUrl(compile('./policy.test.ts').replace("'./policy'", JSON.stringify(policy))));
