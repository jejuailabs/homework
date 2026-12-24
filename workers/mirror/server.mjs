/**
 * Real-time Firestore → Supabase mirror (Cloud Run, Eventarc "document written" trigger on the (default) database).
 * The event only names the document (ce-document header); the current state is read from Firestore, so retries and
 * out-of-order events always land on the latest data. Then the document's share of Berry's map is rewritten.
 * POST /rebuild re-derives the whole map (Cloud Scheduler, nightly). Only IAM-authorised callers reach this service.
 */
import http from 'node:http';
import {initializeApp, applicationDefault} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import postgres from 'postgres';
import {skipped, upsertDocs, deleteDoc, toJson} from './core.mjs';
import {applyOntology, lookups, rebuildAll} from './ontology-writer.mjs';
import {applyWorks} from './works.mjs';

initializeApp({credential: applicationDefault()});
const db = getFirestore();
const sql = postgres(process.env.OURCLASS_DATABASE_URL, {prepare: false, max: 5, idle_timeout: 30, connect_timeout: 10, onnotice: () => {}});
let rebuilding = null;

async function mirror(path) {
  if (skipped(path)) return 'skipped';
  const snap = await db.doc(path).get();
  if (snap.exists) await upsertDocs(sql, [{path, data: snap.data(), createTime: snap.createTime, updateTime: snap.updateTime}]); else await deleteDoc(sql, path);
  await applyWorks(sql, [path]);
  const outcome = await applyOntology(sql, path, snap.exists ? toJson(snap.data()) : null, lookups(sql));
  return `${snap.exists ? 'upserted' : 'deleted'} ${outcome}`;
}

http.createServer(async (req, res) => {
  const reply = (status, body) => {res.writeHead(status, {'content-type': 'application/json'}); res.end(JSON.stringify(body));};
  try {
    if (req.method === 'GET' && req.url === '/health') return reply(200, {ok: true});
    for await (const _ of req) { /* drain the CloudEvent body; the header carries the path */ }
    if (req.method === 'POST' && req.url === '/rebuild') {
      rebuilding ??= rebuildAll(sql).finally(() => {rebuilding = null;});
      const result = await rebuilding;
      console.log(JSON.stringify({rebuild: result}));
      return reply(200, result);
    }
    const document = req.headers['ce-document'];
    if (req.method !== 'POST' || typeof document !== 'string') return reply(400, {error: 'not a Firestore event'});
    const path = document.replace(/^.*?\/documents\//, '');
    const outcome = await mirror(path);
    return reply(200, {path: path.split('/').filter((_, i) => i % 2 === 0).join('/'), outcome});
  } catch (error) {
    // Logged without data. A 500 makes Eventarc retry; the retry re-reads Firestore.
    console.error('mirror failed', error?.code ?? error?.message);
    return reply(500, {error: 'failed'});
  }
}).listen(Number(process.env.PORT) || 8080);
