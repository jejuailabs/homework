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
    if (typeof value.toDate === 'function') {
      const iso = value.toDate().toISOString(), nanos = value.nanoseconds;
      return typeof nanos === 'number' && nanos % 1e6 ? {$ts: iso, $n: nanos} : {$ts: iso};
    }
    if (value instanceof Date) return {$ts: value.toISOString()};
    if (typeof value.latitude === 'number' && typeof value.longitude === 'number' && Object.keys(value).length <= 2) return {$geo: [value.latitude, value.longitude]};
    if (typeof value.path === 'string' && typeof value.firestore === 'object') return {$ref: value.path};
    if (value instanceof Uint8Array) return {$bytes: Buffer.from(value).toString('base64')};
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, toJson(item)]));
  }
  return value;
}

/** Firestore create/update time as sortable text; same as src/modules/data-store/policy.ts fsTime. */
export const fsTime = time => time ? `${String(time.seconds).padStart(15, '0')}.${String(time.nanoseconds).padStart(9, '0')}` : null;

/**
 * Upserts many documents in one statement. rows: [{path, data, createTime, updateTime}] from Firestore snapshots.
 * An older copy never overwrites a newer one (two writers racing): the Firestore update time decides.
 */
export async function upsertDocs(sql, rows) {
  if (!rows.length) return;
  const values = rows.map(({path, data, createTime, updateTime}) => {
    const {collection, parent, id} = splitPath(path);
    return {path, collection, parent, id, data: sql.json(toJson(data)), fs_create: fsTime(createTime), fs_update: fsTime(updateTime)};
  });
  await sql`insert into ourclass.docs ${sql(values, 'path', 'collection', 'parent', 'id', 'data', 'fs_create', 'fs_update')}
    on conflict (path) do update set data = excluded.data, fs_create = excluded.fs_create, fs_update = excluded.fs_update, updated_at = now()
    where ourclass.docs.fs_update is null or excluded.fs_update is null or excluded.fs_update >= ourclass.docs.fs_update`;
}
export const deleteDoc = (sql, path) => sql`delete from ourclass.docs where path = ${path} or path like ${path + '/%'}`;
