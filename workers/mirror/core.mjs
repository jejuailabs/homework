/**
 * Firestore → Supabase mirror (ONTOLOGY_FULL_MAP.md, SUPABASE_MIGRATION_PLAN.md).
 * Every Firestore document is copied as-is into ourclass.docs (same path). Firestore stays the source of truth.
 * Not copied: login secrets and short-lived counters (SKIP). They are listed so nothing is dropped silently.
 */
export const SKIP = new Set([
  // Login and connection secrets stay only in Firebase while Firebase handles sign-in.
  'berryTokens', 'berryAuthCodes', 'berryClients', 'berryGrants', 'berryAppCodes', 'berryAppSessions', 'studentCodes', 'secrets',
  // Counters that expire within hours, and live presence pings.
  'rateLimits', 'cardRateLimits', 'neighborhoodLimits', 'developerMailboxLimits', 'aiUsageHits', 'playPresence', 'canvasPresence', 'canvasChannels',
]);

/** "classes/c1/students/s1" → {collection: 'students', parent: 'classes/c1', id: 's1'}. */
export function splitPath(path) {
  const parts = path.split('/');
  if (parts.length < 2 || parts.length % 2 || parts.some(part => !part)) throw new Error(`Not a document path: ${path}`);
  return {collection: parts[parts.length - 2], parent: parts.slice(0, -2).join('/'), id: parts[parts.length - 1]};
}
/** Skipped when any collection on the path is in SKIP (so a skipped parent hides its children too). */
export const skipped = path => path.split('/').some((part, i) => i % 2 === 0 && SKIP.has(part));

/** Same encoding as src/modules/data-store/policy.ts: timestamps become {"$ts": ISO}. */
export function toJson(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function') return {$ts: value.toDate().toISOString()};
    if (value instanceof Date) return {$ts: value.toISOString()};
    if (typeof value.latitude === 'number' && typeof value.longitude === 'number' && Object.keys(value).length <= 2) return {$geo: [value.latitude, value.longitude]};
    if (typeof value.path === 'string' && typeof value.firestore === 'object') return {$ref: value.path};
    if (value instanceof Uint8Array) return {$bytes: Buffer.from(value).toString('base64')};
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, toJson(item)]));
  }
  return value;
}

/** Upserts many documents in one statement. rows: [{path, data}] with Firestore data. */
export async function upsertDocs(sql, rows) {
  if (!rows.length) return;
  const values = rows.map(({path, data}) => {const {collection, parent, id} = splitPath(path); return {path, collection, parent, id, data: toJson(data)};});
  await sql`insert into ourclass.docs ${sql(values.map(row => ({...row, data: sql.json(row.data)})), 'path', 'collection', 'parent', 'id', 'data')}
    on conflict (path) do update set data = excluded.data, updated_at = now()`;
}
export const deleteDoc = (sql, path) => sql`delete from ourclass.docs where path = ${path} or path like ${path + '/%'}`;
