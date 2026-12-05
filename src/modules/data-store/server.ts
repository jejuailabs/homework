import 'server-only';
import postgres from 'postgres';
import {Timestamp} from 'firebase-admin/firestore';
import {db} from '@/lib/server/admin';
import {DB_WARN_BYTES, copiesToSupabase, fromJson, readsFromSupabase, sameJson, splitPath, storeConfig, toJson, type StoreConfig} from './policy';

/**
 * Supabase side of the Firebase → Supabase move (berry-brain project, `ourclass` schema, account ourclass_app; Berry's
 * account cannot read this schema). Firestore stays the source of truth: writes land there first and are copied here.
 * Any Supabase trouble falls back to Firestore, so a teacher never sees an error from this layer.
 */
type Data = FirebaseFirestore.DocumentData;
export type Reader = {uid: string; role: string};

let client: postgres.Sql | undefined;
export const supabaseReady = () => !!process.env.OURCLASS_DATABASE_URL;
// Transaction pooler (port 6543): no prepared statements, few connections per serverless instance.
const pg = () => client ??= postgres(process.env.OURCLASS_DATABASE_URL!, {prepare: false, max: 3, idle_timeout: 20, connect_timeout: 5, onnotice: () => {}});
const kill = () => process.env.SUPABASE_STORE_DISABLED;
const timestamp = (date: Date) => Timestamp.fromDate(date);
const code = (error: unknown) => (error as {code?: unknown}).code ?? (error as Error).message;

let cached: {at: number; value: StoreConfig} | undefined;
async function config() {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const value = storeConfig((await db().doc('featureAccess/supabaseStore').get()).data());
  cached = {at: Date.now(), value};
  return value;
}

async function upsert(path: string, data: Data) {
  const {collection, parent, id} = splitPath(path), json = toJson(data) as postgres.JSONValue;
  await pg()`insert into ourclass.docs (path, collection, parent, id, data) values (${path}, ${collection}, ${parent}, ${id}, ${pg().json(json)})
    on conflict (path) do update set data = excluded.data, updated_at = now()`;
}

/** Reads one document: from Supabase when the switch is open for this person, else (or on any trouble) from Firestore. */
export async function readDoc(path: string, reader: Reader): Promise<Data | undefined> {
  const {collection} = splitPath(path);
  try {
    if (supabaseReady() && readsFromSupabase(await config(), collection, reader.uid, reader.role, kill())) {
      const [row] = await pg()`select data from ourclass.docs where path = ${path}`;
      if (row) return fromJson(row.data, timestamp) as Data;
      // Not copied yet: serve Firestore and copy it, so the next read comes from Supabase.
      const snap = await db().doc(path).get();
      if (snap.exists) await upsert(path, snap.data()!).catch(error => console.warn('Supabase copy failed', collection, code(error)));
      return snap.data();
    }
  } catch (error) {
    console.warn('Supabase read failed, using Firestore', collection, code(error));
  }
  return (await db().doc(path).get()).data();
}

/** After a Firestore write: copy the document as Firestore now holds it (so merges and sentinels are already resolved). */
export async function copyDoc(path: string) {
  const {collection} = splitPath(path);
  try {
    if (!supabaseReady() || !copiesToSupabase(await config(), collection, kill())) return;
    const snap = await db().doc(path).get();
    if (snap.exists) await upsert(path, snap.data()!);
    else await pg()`delete from ourclass.docs where path = ${path}`;
  } catch (error) {
    // Firestore already has the write; the nightly check repairs Supabase.
    console.warn('Supabase copy failed', collection, code(error));
  }
}

/** Writes Firestore, then copies to Supabase. */
export async function writeDoc(path: string, data: Data, options: {merge?: boolean} = {}) {
  await (options.merge ? db().doc(path).set(data, {merge: true}) : db().doc(path).set(data));
  await copyDoc(path);
}

/**
 * Nightly: for every switched-on root collection, make Supabase match Firestore (copy missing or different documents,
 * drop ones Firestore no longer has) and record what was found. Warns when the database nears the free-plan limit.
 */
export async function compareAndRepair() {
  if (!supabaseReady()) return 'not configured';
  const current = await config(), results: Record<string, unknown> = {};
  for (const collection of Object.keys(current)) {
    if (!copiesToSupabase(current, collection, kill())) continue;
    const [firestore, rows] = await Promise.all([db().collection(collection).get(), pg()`select path, data from ourclass.docs where collection = ${collection} and parent = ''`]);
    const stored = new Map(rows.map(row => [row.path as string, row.data]));
    let missing = 0, mismatched = 0;
    const sample: string[] = [];
    for (const doc of firestore.docs) {
      const path = doc.ref.path, row = stored.get(path);
      stored.delete(path);
      if (row !== undefined && sameJson(toJson(doc.data()), row)) continue;
      if (row === undefined) missing++; else mismatched++;
      if (sample.length < 5) sample.push(doc.id.slice(0, 6));
      await upsert(path, doc.data());
    }
    const extra = [...stored.keys()];
    if (extra.length) await pg()`delete from ourclass.docs where path in ${pg()(extra)}`;
    const [{bytes}] = await pg()`select pg_database_size(current_database())::bigint as bytes`;
    await pg()`insert into ourclass.compare_runs (collection, firebase_count, supabase_count, mismatched, missing, db_bytes, sample)
      values (${collection}, ${firestore.size}, ${rows.length}, ${mismatched}, ${missing + extra.length}, ${bytes}, ${pg().json(sample)})`;
    if (missing || mismatched || extra.length) console.error('Supabase differed from Firestore, repaired', collection, {missing, mismatched, extra: extra.length});
    if (Number(bytes) > DB_WARN_BYTES) console.error('Supabase database is near the free-plan limit', Number(bytes));
    results[collection] = {firestore: firestore.size, missing, mismatched, extra: extra.length};
  }
  return results;
}
