/**
 * Firebase → Supabase move, one collection at a time (SUPABASE_MIGRATION_PLAN.md).
 * Firestore stays the source of truth while a collection is being tried: every write still goes to Firestore, and
 * Supabase gets the same write. The switch only decides where reads come from. Turning it off loses nothing.
 * Pure: no server imports, so the tests run without Firebase or Postgres.
 */
export type StoreMode = 'off' | 'admins' | 'allowlist' | 'all';
export type StoreSwitch = {mode: StoreMode; teacherUids: string[]};
export type StoreConfig = Record<string, StoreSwitch>;

const MODES: readonly StoreMode[] = ['off', 'admins', 'allowlist', 'all'];
/** Collections the code is ready to read from Supabase. Anything else stays on Firestore whatever the switch says. */
export const READY_COLLECTIONS = ['toolPreferences'] as const;

/** featureAccess/supabaseStore = {collections: {toolPreferences: {mode, teacherUids}}}. Unknown values read as off. */
export function storeConfig(data: unknown): StoreConfig {
  const collections = data && typeof data === 'object' ? (data as Record<string, unknown>).collections : undefined;
  const out: StoreConfig = {};
  if (!collections || typeof collections !== 'object') return out;
  for (const [name, raw] of Object.entries(collections as Record<string, unknown>)) {
    if (!(READY_COLLECTIONS as readonly string[]).includes(name) || !raw || typeof raw !== 'object') continue;
    const value = raw as Record<string, unknown>;
    const mode = MODES.includes(value.mode as StoreMode) ? value.mode as StoreMode : 'off';
    const teacherUids = Array.isArray(value.teacherUids) ? value.teacherUids.filter((uid): uid is string => typeof uid === 'string' && uid.length > 0 && uid.length <= 128).slice(0, 500) : [];
    out[name] = {mode, teacherUids};
  }
  return out;
}

/** Whether this person's reads of `collection` come from Supabase. The kill switch (env) closes everything. */
export function readsFromSupabase(config: StoreConfig, collection: string, uid: string, role: string, killSwitch?: string) {
  const value = config[collection];
  if (killSwitch === 'true' || !value || value.mode === 'off') return false;
  if (value.mode === 'all') return true;
  if (role === 'admin' || role === 'superadmin') return true;
  return value.mode === 'allowlist' && value.teacherUids.includes(uid);
}
/** Whether writes are copied to Supabase: as soon as the collection is switched on for anyone. */
export const copiesToSupabase = (config: StoreConfig, collection: string, killSwitch?: string) => killSwitch !== 'true' && !!config[collection] && config[collection].mode !== 'off';

/** "classes/c1/students/s1" → collection 'students', parent 'classes/c1', id 's1'. Refuses odd segment counts. */
export function splitPath(path: string) {
  const parts = path.split('/');
  if (parts.length < 2 || parts.length % 2 || parts.some(part => !part)) throw new Error(`Not a document path: ${path}`);
  return {collection: parts[parts.length - 2], parent: parts.slice(0, -2).join('/'), id: parts[parts.length - 1]};
}

/**
 * Firestore values → JSON for jsonb. Timestamps keep their type as {"$ts": ISO}; everything else is plain JSON.
 * Field deletes and other sentinels must be resolved before this point (the server writes plain data only).
 */
export function toJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === 'object') {
    const maybe = value as {toDate?: () => Date};
    if (typeof maybe.toDate === 'function') return {$ts: maybe.toDate().toISOString()};
    if (value instanceof Date) return {$ts: value.toISOString()};
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined).map(([key, item]) => [key, toJson(item)]));
  }
  return value;
}
/** JSON → Firestore-shaped data. `timestamp` builds the Firestore Timestamp (injected so this file stays pure). */
export function fromJson(value: unknown, timestamp: (date: Date) => unknown): unknown {
  if (Array.isArray(value)) return value.map(item => fromJson(item, timestamp));
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length === 1 && typeof record.$ts === 'string') return timestamp(new Date(record.$ts));
    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, fromJson(item, timestamp)]));
  }
  return value;
}

/** Order-independent comparison of two JSON values, for the nightly Firebase/Supabase check. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((key, i) => key === kb[i] && sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
  }
  return false;
}

/** DB size at which the nightly check warns (free plan turns read-only at 500MB). */
export const DB_WARN_BYTES = 400 * 1024 * 1024;
