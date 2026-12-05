import fs from 'node:fs';
import ts from 'typescript';
import * as firestoreSdk from 'firebase-admin/firestore';
const compile = filename => ts.transpileModule(fs.readFileSync(new URL(filename, import.meta.url), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const policy = moduleUrl(compile('./policy.ts'));
await import(moduleUrl(compile('./policy.test.ts').replace("'./policy'", JSON.stringify(policy))));
// The query engine runs against the real SDK's query and value encoding (offline).
globalThis.firestoreSdk = firestoreSdk;
const order = moduleUrl(compile('./value-order.ts'));
const engine = moduleUrl(compile('./query-engine.ts').replace("'./value-order'", JSON.stringify(order)));
await import(moduleUrl(compile('./engine.test.ts').replace("'./query-engine'", JSON.stringify(engine)).replace("'./value-order'", JSON.stringify(order))));
// The Cloud Run mirror and the app must encode documents identically (rows written by either are read by the switch).
{
  const {default: test} = await import('node:test'), {default: assert} = await import('node:assert/strict');
  const core = await import('../../../workers/mirror/core.mjs'), app = await import(policy);
  test('mirror and app encode Firestore values the same way', () => {
    const db = new firestoreSdk.Firestore({projectId: 'demo'});
    const sample = {s: 'x', n: 1.5, b: true, nil: null, at: new firestoreSdk.Timestamp(1700000000, 123456789), ms: firestoreSdk.Timestamp.fromMillis(1700000000123),
      geo: new firestoreSdk.GeoPoint(33.5, 126.5), ref: db.doc('a/b'), bytes: Buffer.from('hi'), list: [{deep: firestoreSdk.Timestamp.fromMillis(5)}], skip: undefined};
    assert.deepEqual(core.toJson(sample), app.toJson(sample));
    assert.deepEqual(app.toJson(sample).at, {$ts: '2023-11-14T22:13:20.123Z', $n: 123456789});
    assert.equal(core.fsTime({seconds: 5, nanoseconds: 7}), app.fsTime({seconds: 5, nanoseconds: 7}));
  });
}
