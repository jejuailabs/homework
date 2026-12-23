import fs from 'node:fs';
import ts from 'typescript';
const compile = filename => ts.transpileModule(fs.readFileSync(new URL(filename, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const dataUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const characters = dataUrl(compile('../characters.ts'));
const submission = dataUrl(compile('../assignment-submission.ts'));
const policy = dataUrl(compile('./policy.ts').replace("'../characters'", JSON.stringify(characters)).replace("'../assignment-submission'", JSON.stringify(submission)));
const exhibition = dataUrl(compile('./exhibition-policy.ts').replace("'./policy'", JSON.stringify(policy)));
await import(dataUrl(compile('./exhibition.test.ts').replace("'./exhibition-policy'", JSON.stringify(exhibition))));
await import(dataUrl(compile('../exhibition-tags.test.ts').replace("'./exhibition-tags'", JSON.stringify(dataUrl(compile('../exhibition-tags.ts').replace("'./exhibition-halls'", JSON.stringify(dataUrl(compile('../exhibition-halls.ts')))))))));
const metadata=dataUrl(compile('../exhibition-metadata.ts'));
const matching=dataUrl(compile('../artwork-student-matching.ts'));
await import(dataUrl(compile('../artwork-student-matching.test.ts').replace("'./artwork-student-matching'",JSON.stringify(matching))));
const author=dataUrl(compile('./artwork-author-policy.ts').replace("'./policy'",JSON.stringify(policy)));
await import(dataUrl(compile('./exhibition-upgrade.test.ts').replace("'../exhibition-metadata'",JSON.stringify(metadata)).replace("'./artwork-author-policy'",JSON.stringify(author))));
const whitekneeWorld = dataUrl(compile('../whiteknee-world-model.ts'));
await import(dataUrl(compile('../whiteknee-world-model.test.ts').replace("'./whiteknee-world-model'", JSON.stringify(whitekneeWorld)).replace("'three'", JSON.stringify(import.meta.resolve('three')))));
await import('./run-exhibition-companion-tests.mjs');
{
  const characters = dataUrl(compile('../characters.ts'));
  const storage = dataUrl('export default {ready:false,bucket:"",prefix:"",downloadToken:""};');
  const walker = dataUrl(compile('../exhibition-walker.ts').replace("'./characters'", JSON.stringify(characters)).replace("'@/data/exhibition-walker-storage.json'", JSON.stringify(storage)));
  await import(dataUrl(compile('../exhibition-walker.test.ts').replace("'./exhibition-walker'", JSON.stringify(walker))));
}
