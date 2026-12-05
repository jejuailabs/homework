import 'server-only';
import {type AggregateQuerySnapshot, DocumentReference, DocumentSnapshot, GeoPoint, Query, QueryDocumentSnapshot, QuerySnapshot, Timestamp, WriteBatch, type Firestore} from 'firebase-admin/firestore';
import {pg, supabaseReady, killed} from './pg';
import {engineMode, fsTime, splitPath, toJson, type EngineConfig, type EngineMode, engineConfig} from './policy';
import {prefilter, runQuery, type Candidate, type Fields, type StructuredQuery} from './query-engine';
import {compareValues, type Value} from './value-order';

/**
 * Supabase as the read side of Firestore, without touching the ~500 call sites: Query.get, Firestore.getAll (and so
 * DocumentReference.get) and count() are answered from ourclass.docs when the collection's switch says so.
 * - Writes still go to Firestore only. After every commit (set/update/delete/batch/transaction) the written documents
 *   are re-read from Firestore and copied, so the next read anywhere already sees them. The Cloud Run mirror copies
 *   everything else (other writers) within seconds.
 * - Transactions always read Firestore (they need its locks).
 * - Modes per collection (featureAccess/supabaseStore.engine): off, shadow (serve Firestore, also run Supabase and
 *   record agreement in ourclass.shadow_stats), on (serve Supabase). Any Supabase failure serves Firestore.
 * - The snapshots are the SDK's own classes, built from the same wire format, so data(), get(), updateTime behave alike.
 */
type Row = {path: string; data: unknown; fs_create: string | null; fs_update: string | null};
type Internal = {_queryOptions: {collectionId: string; parentPath: {relativeName: string}; allDescendants: boolean; kindless: boolean; limitType?: unknown; converter: unknown}; toStructuredQuery(force?: boolean): StructuredQuery};
type Serializer = {encodeFields(obj: unknown): Fields};
const MAX_ROWS = 5000;

let installed = false;
export function installSupabaseReads(fs: Firestore) {
  if (installed) return;
  installed = true;
  const serializer = (fs as unknown as {_serializer: Serializer})._serializer;
  const defaultConverter = (fs.collection('x') as unknown as Internal)._queryOptions.converter;
  const queryGet = Query.prototype.get, getAll = Object.getPrototypeOf(fs).getAll as Firestore['getAll'];
  const aggregateProto = Object.getPrototypeOf(fs.collection('x').count()), aggregateGet = aggregateProto.get;
  const commit = (WriteBatch.prototype as unknown as {_commit: (options?: unknown) => Promise<unknown>})._commit;
  const firestoreGetAll = (...refs: DocumentReference[]) => getAll.apply(fs, refs as [DocumentReference]);

  // ---- switch config (read straight from Firestore, cached) -------------------------------------------------------
  let cached: {at: number; value: EngineConfig} | undefined, loading: Promise<EngineConfig> | undefined;
  const cooldown = new Map<string, number>();
  async function config() {
    if (cached && Date.now() - cached.at < 30_000) return cached.value;
    loading ??= firestoreGetAll(fs.doc('featureAccess/supabaseStore')).then(([snap]) => {
      cached = {at: Date.now(), value: engineConfig(snap.data())}; return cached.value;
    }).finally(() => {loading = undefined;});
    return loading;
  }
  async function modeOf(collection: string): Promise<EngineMode> {
    if (!supabaseReady() || killed() || (cooldown.get(collection) ?? 0) > Date.now()) return 'off';
    // Local comparison runs only (scripts): force a mode without touching the live switch.
    const forced = process.env.NODE_ENV !== 'production' ? process.env.SUPABASE_ENGINE_FORCE : undefined;
    if (forced === 'on' || forced === 'shadow') return engineMode({default: forced, collections: {}}, collection);
    return engineMode(await config(), collection);
  }

  // ---- JSON row → SDK snapshot ------------------------------------------------------------------------------------
  const fromJson = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(fromJson);
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>, keys = Object.keys(record);
      if (typeof record.$ts === 'string' && keys.every(key => key === '$ts' || key === '$n')) {
        const ms = Date.parse(record.$ts), seconds = Math.floor(ms / 1000);
        return new Timestamp(seconds, typeof record.$n === 'number' ? record.$n : (ms - seconds * 1000) * 1e6);
      }
      if (keys.length === 1 && Array.isArray(record.$geo)) return new GeoPoint(record.$geo[0], record.$geo[1]);
      if (keys.length === 1 && typeof record.$ref === 'string') return fs.doc(record.$ref);
      if (keys.length === 1 && typeof record.$bytes === 'string') return Buffer.from(record.$bytes, 'base64');
      return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, fromJson(item)]));
    }
    return value;
  };
  const time = (value: string | null) => {const [s, n] = (value ?? '').split('.'); return new Timestamp(Number(s), Number(n));};
  const candidate = (row: Row): Candidate & {row: Row} => ({name: (fs.doc(row.path) as unknown as {formattedName: string}).formattedName, fields: serializer.encodeFields(fromJson(row.data)), row});
  const snapshot = (path: string, fields: Fields, row: Row, readTime: Timestamp) =>
    new (QueryDocumentSnapshot as unknown as new (...args: unknown[]) => QueryDocumentSnapshot)(fs.doc(path), fields, readTime, time(row.fs_create), time(row.fs_update));

  // ---- Supabase reads ---------------------------------------------------------------------------------------------
  async function rowsFor(collection: string, parent: string, query: StructuredQuery) {
    const sql = pg(), pre = prefilter(query);
    const conditions = [
      ...(pre.ids ? [sql`and id = any(${pre.ids})`] : []),
      ...pre.contains.map(json => sql`and data @> ${sql.json(json as never)}`),
      ...pre.ranges.map(range => {
        const p = range.path, at = range.kind === 'ts' ? [...p, '$ts'] : p, ge = range.op === '>=';
        if (range.kind === 'ts') return ge ? sql`and (data #> ${p}::text[]) ? '$ts' and (data #>> ${at}::text[]) >= ${range.value}` : sql`and (data #> ${p}::text[]) ? '$ts' and (data #>> ${at}::text[]) <= ${range.value}`;
        if (range.kind === 'number') return ge ? sql`and jsonb_typeof(data #> ${p}::text[]) = 'number' and (data #>> ${p}::text[])::numeric >= ${range.value}` : sql`and jsonb_typeof(data #> ${p}::text[]) = 'number' and (data #>> ${p}::text[])::numeric <= ${range.value}`;
        return ge ? sql`and jsonb_typeof(data #> ${p}::text[]) = 'string' and (data #>> ${p}::text[]) collate "C" >= ${range.value}` : sql`and jsonb_typeof(data #> ${p}::text[]) = 'string' and (data #>> ${p}::text[]) collate "C" <= ${range.value}`;
      }),
    ];
    const rows = await sql<Row[]>`select path, data, fs_create, fs_update from ourclass.docs where collection = ${collection} and parent = ${parent} ${conditions.reduce((all, part) => sql`${all} ${part}`, sql``)} limit ${MAX_ROWS + 1}`;
    if (rows.length > MAX_ROWS) throw Object.assign(new Error('too many rows'), {code: 'TOO_MANY_ROWS'});
    if (rows.some(row => !row.fs_update)) throw Object.assign(new Error('rows without Firestore times'), {code: 'NO_TIMES'});
    return rows;
  }
  async function supabaseQuery(query: Query) {
    const internal = query as unknown as Internal, {collectionId, parentPath} = internal._queryOptions;
    const structured = internal.toStructuredQuery(true), started = Date.now();
    const rows = await rowsFor(collectionId, parentPath.relativeName, structured);
    const result = runQuery(structured, rows.map(candidate)) as (Candidate & {row: Row})[];
    const readTime = Timestamp.now();
    const docs = result.map(doc => snapshot(doc.row.path, doc.fields, doc.row, readTime));
    // docChanges() of a one-off get: every document was "added" (same as the SDK).
    const changes = docs.map((doc, i) => ({type: 'added', doc, oldIndex: -1, newIndex: i}));
    const snap = new (QuerySnapshot as unknown as new (...args: unknown[]) => QuerySnapshot)(query, readTime, docs.length, () => docs, () => changes);
    return {snap, ms: Date.now() - started, scanned: rows.length};
  }
  function routable(query: Query) {
    const options = (query as unknown as Internal)._queryOptions;
    return !options.allDescendants && !options.kindless && options.converter === defaultConverter && options.limitType !== 1;
  }

  // ---- shadow bookkeeping -----------------------------------------------------------------------------------------
  type Stat = {ok: number; mismatched: number; fellBack: number; fsMs: number; sbMs: number; scanned: number; last?: string};
  const stats = new Map<string, Stat>();
  let lastFlush = 0, pending = 0;
  const stat = (collection: string) => {let s = stats.get(collection); if (!s) stats.set(collection, s = {ok: 0, mismatched: 0, fellBack: 0, fsMs: 0, sbMs: 0, scanned: 0}); return s;};
  async function flush(force = false) {
    if (!stats.size || (!force && pending < 25 && Date.now() - lastFlush < 10_000)) return;
    const entries = [...stats]; stats.clear(); pending = 0; lastFlush = Date.now();
    for (const [collection, s] of entries) {
      await pg()`insert into ourclass.shadow_stats (collection, ok, mismatched, fell_back, firestore_ms, supabase_ms, rows_scanned, last_mismatch, last_mismatch_at)
        values (${collection}, ${s.ok}, ${s.mismatched}, ${s.fellBack}, ${s.fsMs}, ${s.sbMs}, ${s.scanned}, ${s.last ?? null}, ${s.last ? new Date() : null})
        on conflict (collection) do update set ok = shadow_stats.ok + excluded.ok, mismatched = shadow_stats.mismatched + excluded.mismatched,
          fell_back = shadow_stats.fell_back + excluded.fell_back, firestore_ms = shadow_stats.firestore_ms + excluded.firestore_ms,
          supabase_ms = shadow_stats.supabase_ms + excluded.supabase_ms, rows_scanned = shadow_stats.rows_scanned + excluded.rows_scanned,
          last_mismatch = coalesce(excluded.last_mismatch, shadow_stats.last_mismatch), last_mismatch_at = coalesce(excluded.last_mismatch_at, shadow_stats.last_mismatch_at), updated_at = now()`;
    }
  }
  const record = (collection: string, change: Partial<Stat>) => {
    const s = stat(collection);
    for (const [key, value] of Object.entries(change)) if (typeof value === 'number') (s as unknown as Record<string, number>)[key] += value; else if (value) s.last = value;
    pending++;
    void flush().catch(error => console.warn('shadow stats flush failed', (error as {code?: string}).code));
  };
  const sameDoc = (a: DocumentSnapshot, b: DocumentSnapshot) => {
    if (a.exists !== b.exists || a.id !== b.id) return 'exists';
    if (!a.exists) return null;
    if (a.updateTime?.valueOf() !== b.updateTime?.valueOf()) return 'updateTime';
    const fa = (a as unknown as {_fieldsProto: Fields})._fieldsProto, fb = (b as unknown as {_fieldsProto: Fields})._fieldsProto;
    return compareValues({mapValue: {fields: fa ?? {}}} as Value, {mapValue: {fields: fb ?? {}}} as Value) === 0 ? null : 'data';
  };
  const shape = (query: Query) => {
    const q = (query as unknown as Internal).toStructuredQuery(false);
    const where = JSON.stringify(q.where ?? {}).match(/"fieldPath":"[^"]+"|"op":"[A-Z_]+"/g)?.join(' ') ?? '';
    return `${(query as unknown as Internal)._queryOptions.collectionId} ${where} order=${(q.orderBy ?? []).map(o => o.field.fieldPath).join(',')} limit=${JSON.stringify(q.limit ?? null)}`.slice(0, 300);
  };

  // ---- patches ----------------------------------------------------------------------------------------------------
  Query.prototype.get = async function (this: Query) {
    if (!routable(this)) return queryGet.call(this);
    const collection = (this as unknown as Internal)._queryOptions.collectionId, mode = await modeOf(collection);
    if (mode === 'off') return queryGet.call(this);
    if (mode === 'on') {
      try {return (await supabaseQuery(this)).snap;}
      catch (error) {record(collection, {fellBack: 1}); console.warn('Supabase query failed, using Firestore', collection, (error as {code?: string}).code, (error as Error).message?.slice(0, 160)); return queryGet.call(this);}
    }
    const started = Date.now();
    const [real, shadow] = await Promise.all([queryGet.call(this).then(snap => ({snap, ms: Date.now() - started})), supabaseQuery(this).catch((error: unknown) => error as Error)]);
    if (shadow instanceof Error) record(collection, {fellBack: 1, fsMs: real.ms, last: `error ${(shadow as {code?: string}).code ?? shadow.message}`.slice(0, 200)});
    else {
      const a = real.snap.docs, b = shadow.snap.docs;
      const diff = a.length !== b.length ? `count ${a.length}/${b.length}` : a.map((doc, i) => sameDoc(doc, b[i]) && `${sameDoc(doc, b[i])} at ${i}`).find(Boolean);
      record(collection, diff ? {mismatched: 1, fsMs: real.ms, sbMs: shadow.ms, scanned: shadow.scanned, last: `${diff}: ${shape(this)}`} : {ok: 1, fsMs: real.ms, sbMs: shadow.ms, scanned: shadow.scanned});
    }
    return real.snap;
  } as typeof Query.prototype.get;

  (Object.getPrototypeOf(fs) as Firestore).getAll = async function (this: Firestore, ...args: unknown[]) {
    const refs = args as DocumentReference[];
    if (!refs.length || refs.some(ref => !(ref instanceof DocumentReference))) return getAll.apply(this, args as [DocumentReference]);
    const collections = [...new Set(refs.map(ref => ref.parent.id))], modes = await Promise.all(collections.map(modeOf));
    const mode: EngineMode = modes.every(m => m === 'on') ? 'on' : modes.every(m => m !== 'off') ? 'shadow' : 'off';
    if (mode === 'off') return getAll.apply(this, args as [DocumentReference]);
    const fromSupabase = async () => {
      const started = Date.now(), paths = [...new Set(refs.map(ref => ref.path))];
      const rows = await pg()<Row[]>`select path, data, fs_create, fs_update from ourclass.docs where path = any(${paths})`;
      if (rows.some(row => !row.fs_update)) throw Object.assign(new Error('rows without Firestore times'), {code: 'NO_TIMES'});
      const byPath = new Map(rows.map(row => [row.path, row])), readTime = Timestamp.now();
      const snaps = refs.map(ref => {
        const row = byPath.get(ref.path);
        return row ? snapshot(ref.path, candidate(row).fields, row, readTime) : new (DocumentSnapshot as unknown as new (...args: unknown[]) => DocumentSnapshot)(ref, undefined, readTime);
      });
      return {snaps, ms: Date.now() - started};
    };
    const label = collections.length === 1 ? collections[0] : 'getAll:mixed';
    if (mode === 'on') {
      try {return (await fromSupabase()).snaps;}
      catch (error) {record(label, {fellBack: 1}); console.warn('Supabase getAll failed, using Firestore', label, (error as {code?: string}).code ?? (error as Error).message); return getAll.apply(this, args as [DocumentReference]);}
    }
    const started = Date.now();
    const [real, shadow] = await Promise.all([getAll.apply(this, args as [DocumentReference]).then(snaps => ({snaps, ms: Date.now() - started})), fromSupabase().catch((error: unknown) => error as Error)]);
    if (shadow instanceof Error) record(label, {fellBack: 1, fsMs: real.ms, last: `error ${(shadow as {code?: string}).code ?? shadow.message}`.slice(0, 200)});
    else {
      const diff = real.snaps.map((doc, i) => sameDoc(doc, shadow.snaps[i]) && `${sameDoc(doc, shadow.snaps[i])} ${doc.ref.parent.id}`).find(Boolean);
      record(label, diff ? {mismatched: 1, fsMs: real.ms, sbMs: shadow.ms, last: `get ${diff}`} : {ok: 1, fsMs: real.ms, sbMs: shadow.ms});
    }
    return real.snaps;
  } as Firestore['getAll'];

  aggregateProto.get = async function (this: {_query: Query; _aggregates: Record<string, {aggregateType: string}>}) {
    const query = this._query, onlyCount = Object.values(this._aggregates).every(field => field.aggregateType === 'count');
    if (!onlyCount || !routable(query)) return aggregateGet.call(this);
    const collection = (query as unknown as Internal)._queryOptions.collectionId, mode = await modeOf(collection);
    if (mode === 'off') return aggregateGet.call(this);
    const counted = async () => {
      const {snap, ms} = await supabaseQuery(query);
      const data = Object.fromEntries(Object.keys(this._aggregates).map(alias => [alias, snap.size]));
      // Same surface as the SDK's AggregateQuerySnapshot (not exported as a value): query, readTime, data(), isEqual().
      const readTime = Timestamp.now(), aggregate = this;
      const result = {query: aggregate, readTime, data: () => ({...data}), isEqual: (other: {query?: unknown; data?: () => unknown}) => other?.query === aggregate && JSON.stringify(other.data?.()) === JSON.stringify(data)};
      return {result: result as unknown as AggregateQuerySnapshot<never>, size: snap.size, ms};
    };
    if (mode === 'on') {
      try {return (await counted()).result;}
      catch (error) {record(collection, {fellBack: 1}); console.warn('Supabase count failed, using Firestore', collection, (error as {code?: string}).code, (error as Error).message?.slice(0, 160)); return aggregateGet.call(this);}
    }
    const started = Date.now();
    const [real, shadow] = await Promise.all([aggregateGet.call(this).then((snap: AggregateQuerySnapshot<never>) => ({snap, ms: Date.now() - started})), counted().catch((error: unknown) => error as Error)]);
    if (shadow instanceof Error) record(collection, {fellBack: 1, fsMs: real.ms, last: `count error ${(shadow as {code?: string}).code ?? shadow.message}`.slice(0, 200)});
    else {
      const want = Object.values(real.snap.data() as Record<string, number>)[0];
      record(collection, want === shadow.size ? {ok: 1, fsMs: real.ms, sbMs: shadow.ms} : {mismatched: 1, fsMs: real.ms, sbMs: shadow.ms, last: `count ${want}/${shadow.size}: ${shape(query)}`});
    }
    return real.snap;
  };

  // Read-your-writes: after Firestore accepts a commit, copy exactly those documents (as Firestore now holds them).
  (WriteBatch.prototype as unknown as {_commit: (options?: unknown) => Promise<unknown>})._commit = async function (this: {_ops: {docPath: string}[]}, options?: unknown) {
    const paths = [...new Set(this._ops.map(op => op.docPath))];
    const result = await commit.call(this, options);
    await syncPaths(paths).catch(error => console.warn('Supabase write copy failed', (error as {code?: string}).code ?? (error as Error).message));
    return result;
  };
  async function syncPaths(paths: string[]) {
    if (!paths.length || !supabaseReady() || killed()) return;
    const wanted: string[] = [];
    for (const path of paths) if (await modeOf(splitPath(path).collection) !== 'off') wanted.push(path);
    if (!wanted.length) return;
    try {
      const snaps = await firestoreGetAll(...wanted.map(path => fs.doc(path)));
      await copySnapshots(snaps);
    } catch (error) {
      // Until the mirror catches up, this instance reads those collections from Firestore.
      for (const path of wanted) cooldown.set(splitPath(path).collection, Date.now() + 60_000);
      throw error;
    }
  }
  async function copySnapshots(snaps: DocumentSnapshot[]) {
    const sql = pg();
    for (const snap of snaps) {
      const {collection, parent, id} = splitPath(snap.ref.path);
      if (!snap.exists) {await sql`delete from ourclass.docs where path = ${snap.ref.path}`; continue;}
      await sql`insert into ourclass.docs (path, collection, parent, id, data, fs_create, fs_update)
        values (${snap.ref.path}, ${collection}, ${parent}, ${id}, ${sql.json(toJson(snap.data()) as never)}, ${fsTime(snap.createTime!)}, ${fsTime(snap.updateTime!)})
        on conflict (path) do update set data = excluded.data, fs_create = excluded.fs_create, fs_update = excluded.fs_update, updated_at = now()
        where ourclass.docs.fs_update is null or excluded.fs_update >= ourclass.docs.fs_update`;
    }
  }
}
