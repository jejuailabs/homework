import 'server-only';
import {db} from '@/lib/server/admin';
import {pg, supabaseReady} from './pg';
import {DB_WARN_BYTES} from './policy';

/**
 * Firebase → Supabase move. Reads are routed for the whole app by firestore-switch.ts (installed in db()), so these
 * helpers are plain Firestore calls kept for the call sites that already use them.
 */
type Data = FirebaseFirestore.DocumentData;
export type Reader = {uid: string; role: string};

export async function readDoc(path: string, _reader: Reader): Promise<Data | undefined> {
  return (await db().doc(path).get()).data();
}
/** Writes Firestore; the switch copies the document to Supabase right after the commit. */
export async function writeDoc(path: string, data: Data, options: {merge?: boolean} = {}) {
  await (options.merge ? db().doc(path).set(data, {merge: true}) : db().doc(path).set(data));
}

/** Nightly: shadow agreement per collection and database size (the free plan turns read-only at 500MB). */
export async function compareAndRepair() {
  if (!supabaseReady()) return 'not configured';
  const [{bytes}] = await pg()`select pg_database_size(current_database())::bigint as bytes`;
  const rows = await pg()`select collection, ok, mismatched, fell_back from ourclass.shadow_stats where mismatched > 0 or fell_back > 0 order by mismatched desc limit 20`;
  if (Number(bytes) > DB_WARN_BYTES) console.error('Supabase database is near the free-plan limit', Number(bytes));
  if (rows.length) console.error('Supabase reads disagreed with Firestore', rows.map(row => `${row.collection}:${row.mismatched}/${row.fell_back}`).join(' '));
  return {dbMB: Math.round(Number(bytes) / 1048576), problems: rows.length};
}
