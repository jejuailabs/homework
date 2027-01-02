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
 * Firestore values → JSON for jsonb. Same encoding as workers/mirror/core.mjs (a test keeps them identical):
 * Timestamp {"$ts": ISO, "$n": nanoseconds when finer than ms}, GeoPoint {"$geo": [lat, lng]}, reference {"$ref": path},
 * bytes {"$bytes": base64}. Field deletes and other sentinels are resolved before this point (we copy what Firestore holds).
 */
export function toJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === 'object') {
    const maybe = value as {toDate?: () => Date; nanoseconds?: number; latitude?: unknown; longitude?: unknown; path?: unknown; firestore?: unknown};
    if (typeof maybe.toDate === 'function') {
      const iso = maybe.toDate().toISOString(), nanos = maybe.nanoseconds;
      return typeof nanos === 'number' && nanos % 1e6 ? {$ts: iso, $n: nanos} : {$ts: iso};
    }
    if (value instanceof Date) return {$ts: value.toISOString()};
    if (typeof maybe.latitude === 'number' && typeof maybe.longitude === 'number' && Object.keys(value).length <= 2) return {$geo: [maybe.latitude, maybe.longitude]};
    if (typeof maybe.path === 'string' && typeof maybe.firestore === 'object') return {$ref: maybe.path};
    if (value instanceof Uint8Array) return {$bytes: Buffer.from(value).toString('base64')};
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined).map(([key, item]) => [key, toJson(item)]));
  }
  return value;
}
/** JSON → Firestore-shaped data (timestamps only; the read switch has the full decoder). */
export function fromJson(value: unknown, timestamp: (date: Date) => unknown): unknown {
  if (Array.isArray(value)) return value.map(item => fromJson(item, timestamp));
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.$ts === 'string' && Object.keys(record).every(key => key === '$ts' || key === '$n')) return timestamp(new Date(record.$ts));
    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, fromJson(item, timestamp)]));
  }
  return value;
}

/** Firestore create/update time as sortable text "000001733400000.123456789" (seconds padded, nanoseconds). */
export const fsTime = (time: {seconds: number; nanoseconds: number}) => `${String(time.seconds).padStart(15, '0')}.${String(time.nanoseconds).padStart(9, '0')}`;

/**
 * Read switch for the whole app (firestore-switch.ts): featureAccess/supabaseStore.engine =
 * {default: 'off'|'shadow'|'on', collections: {name: mode}}. Some collections always read Firestore:
 * the switch itself and runtime flags (must apply instantly), login secrets and counters that are never copied,
 * and live rooms written straight from browsers.
 */
export type EngineMode = 'off' | 'shadow' | 'on';
export type EngineConfig = {default: EngineMode; collections: Record<string, EngineMode>};
const ENGINE_MODES: readonly EngineMode[] = ['off', 'shadow', 'on'];
export const ALWAYS_FIRESTORE = new Set([
  'featureAccess', 'runtimeConfig', 'photoTidyJobs',
  'berryTokens', 'berryAuthCodes', 'berryClients', 'berryGrants', 'berryAppCodes', 'berryAppSessions', 'studentCodes', 'secrets',
  'rateLimits', 'cardRateLimits', 'neighborhoodLimits', 'developerMailboxLimits', 'aiUsageHits',
  'playPresence', 'canvasPresence', 'canvasChannels', 'players', 'playRooms', 'rounds', 'answers', 'settlements', 'canvasEvents', 'canvasRevisions', 'canvasWriters', 'canvasAssets',
]);
export function engineConfig(data: unknown): EngineConfig {
  const raw = data && typeof data === 'object' ? (data as Record<string, unknown>).engine : undefined;
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const mode = (item: unknown): EngineMode => ENGINE_MODES.includes(item as EngineMode) ? item as EngineMode : 'off';
  const collections: Record<string, EngineMode> = {};
  if (value.collections && typeof value.collections === 'object') for (const [name, item] of Object.entries(value.collections as Record<string, unknown>)) collections[name] = mode(item);
  return {default: mode(value.default), collections};
}
export const engineMode = (config: EngineConfig, collection: string): EngineMode => ALWAYS_FIRESTORE.has(collection) ? 'off' : config.collections[collection] ?? config.default;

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
