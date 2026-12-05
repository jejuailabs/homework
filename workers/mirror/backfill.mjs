/**
 * One-time (and repeatable) full copy: walks every Firestore collection, subcollections included, into ourclass.docs.
 * Usage (from the repo root): node --env-file=.env.local workers/mirror/backfill.mjs
 * Needs FIREBASE_SERVICE_ACCOUNT_JSON (or default credentials) and OURCLASS_DATABASE_URL. Prints counts only.
 */
import {initializeApp, cert, applicationDefault} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import postgres from 'postgres';
import {SKIP, skipped, upsertDocs} from './core.mjs';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
let credential = applicationDefault();
if (raw) {let parsed; try {parsed = JSON.parse(raw);} catch {parsed = JSON.parse(Buffer.from(raw, 'base64').toString());} credential = cert(parsed);}
initializeApp({credential});
const db = getFirestore();
const sql = postgres(process.env.OURCLASS_DATABASE_URL, {prepare: false, max: 2, onnotice: () => {}});

const counts = new Map(), skippedCounts = new Map();
const seen = new Set();
async function walk(collection) {
  if (SKIP.has(collection.id)) {skippedCounts.set(collection.id, (skippedCounts.get(collection.id) ?? 0) + 1); return;}
  let last;
  for (;;) {
    let query = collection.orderBy('__name__').limit(400);
    if (last) query = query.startAfter(last);
    const snap = await query.get();
    if (snap.empty) break;
    const rows = snap.docs.filter(doc => !skipped(doc.ref.path)).map(doc => ({path: doc.ref.path, data: doc.data(), createTime: doc.createTime, updateTime: doc.updateTime}));
    await upsertDocs(sql, rows);
    rows.forEach(row => seen.add(row.path));
    counts.set(collection.id, (counts.get(collection.id) ?? 0) + rows.length);
    for (const doc of snap.docs) for (const child of await doc.ref.listCollections()) await walk(child);
    last = snap.docs[snap.docs.length - 1];
    if (snap.size < 400) break;
  }
}
const started = Date.now();
for (const collection of await db.listCollections()) await walk(collection);
// Documents that only exist as parents of subcollections (no fields) are reached through listDocuments.
for (const collection of await db.listCollections()) {
  if (SKIP.has(collection.id)) continue;
  for (const ref of await collection.listDocuments()) if (!seen.has(ref.path)) for (const child of await ref.listCollections()) await walk(child);
}
// Rows Firestore no longer has (deleted since an earlier run) are removed.
const stale = (await sql`select path from ourclass.docs`).map(row => row.path).filter(path => !seen.has(path) && !path.startsWith('selftest/'));
for (let i = 0; i < stale.length; i += 500) await sql`delete from ourclass.docs where path in ${sql(stale.slice(i, i + 500))}`;
const [{bytes}] = await sql`select pg_database_size(current_database())::bigint as bytes`;
console.log(JSON.stringify({documents: seen.size, collections: counts.size, removedStale: stale.length, skipped: Object.fromEntries(skippedCounts), dbMB: Math.round(Number(bytes) / 1048576), seconds: Math.round((Date.now() - started) / 1000)}));
console.log([...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${id}:${n}`).join(' '));
await sql.end();
