import 'server-only';
import {PassThrough, Readable} from 'node:stream';
import type {Bucket, File} from '@google-cloud/storage';
import {pg, supabaseReady} from '@/modules/data-store/pg';
import {r2Configured, r2Delete, r2FilesBucket, r2Get, r2Head, r2Put, r2ReadUrl, r2UploadUrl} from './r2';

/**
 * One storage door for every file (owner decision 2026-12-06): new files go to Cloudflare R2, files already in Firebase
 * Storage stay there and keep working. `ourclass.files` (Supabase) lists every path stored in R2; a path not listed
 * lives in Firebase. Callers keep using the Firebase Bucket/File API (`bucket().file(path)…`); this wraps it.
 *
 * Safety: any doubt sends a write to Firebase as before (switch `featureAccess/filesR2` mode 'off', R2 or the list not
 * set up, an R2 or list error). Reads check the list; if the list cannot be read, R2 itself is asked.
 */

/** Generated work files the server builds with Firebase-only operations (compose, streams, prefix deletes) and paths the
 * video worker reads or writes. Not user uploads; they stay where they are. */
const FIREBASE_ONLY = ['class-artbooks/', 'admin-exports/', 'exports/', 'processed-videos/', 'blog/', 'r2-videos/'];
export const firebaseOnly = (path: string) => FIREBASE_ONLY.some(prefix => path.startsWith(prefix));

type Store = 'r2' | 'firebase';
const TTL = 60_000;
const cache = new Map<string, {store: Store; at: number}>();
const remember = (path: string, store: Store) => {cache.set(path, {store, at: Date.now()}); if (cache.size > 20_000) cache.delete(cache.keys().next().value!);};
const bucketName = () => r2FilesBucket();
const r2Ready = () => Boolean(bucketName()) && r2Configured(bucketName());

let pending: Map<string, ((store: Store) => void)[]> | null = null;
async function flush() {
  const batch = pending!; pending = null;
  const paths = [...batch.keys()], inR2 = new Set<string>();
  try {
    if (!supabaseReady()) throw new Error('FILES_LIST_NOT_CONFIGURED');
    const rows = await pg()`select path from ourclass.files where path in ${pg()(paths)}`;
    for (const row of rows) inR2.add(row.path as string);
  } catch (error) {
    console.warn('File list unreadable, asking R2', (error as Error).message);
    await Promise.all(paths.map(async path => {try {if (await r2Head(path, bucketName())) inR2.add(path);} catch {/* Firebase */}}));
  }
  for (const path of paths) {const store: Store = inR2.has(path) ? 'r2' : 'firebase'; remember(path, store); for (const done of batch.get(path)!) done(store);}
}
/** Where a file lives. Lookups made in the same tick share one query. */
export function storeOf(path: string): Promise<Store> {
  if (firebaseOnly(path) || !r2Ready()) return Promise.resolve('firebase');
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.store);
  return new Promise(resolve => {
    if (!pending) {pending = new Map(); queueMicrotask(() => void flush());}
    const list = pending.get(path) ?? []; list.push(resolve); pending.set(path, list);
  });
}

let switchCache: {at: number; on: boolean} | undefined;
async function switchOn() {
  if (switchCache && Date.now() - switchCache.at < TTL) return switchCache.on;
  let on = true;
  try {
    const {db} = await import('./admin');
    on = (await db().doc('featureAccess/filesR2').get()).data()?.mode !== 'off';
  } catch {on = true;}
  switchCache = {at: Date.now(), on};
  return on;
}
/** Where a new file at this path should go. */
export async function writeStore(path: string): Promise<Store> {
  if (firebaseOnly(path) || !r2Ready() || !supabaseReady()) return 'firebase';
  return (await switchOn()) ? 'r2' : 'firebase';
}
export async function register(path: string, meta: {size?: number; contentType?: string; cacheControl?: string}) {
  await pg()`insert into ourclass.files (path, size, content_type, cache_control) values (${path}, ${meta.size ?? null}, ${meta.contentType ?? null}, ${meta.cacheControl ?? null})
    on conflict (path) do update set size = excluded.size, content_type = excluded.content_type, cache_control = coalesce(excluded.cache_control, ourclass.files.cache_control), created_at = now()`;
  remember(path, 'r2');
}
export async function unregister(path: string) {
  await pg()`delete from ourclass.files where path = ${path}`;
  remember(path, 'firebase');
}
async function cacheControlOf(path: string) {
  try {return ((await pg()`select cache_control from ourclass.files where path = ${path}`)[0]?.cache_control as string | null) ?? undefined;} catch {return undefined;}
}

const UPLOAD_SECONDS = 24 * 3600;
const toDate = (value: unknown) => value instanceof Date ? value : new Date(value as string | number);
type AnyArgs = any[]; // eslint-disable-line @typescript-eslint/no-explicit-any

function wrapFile(base: File, bucketRef: () => Bucket): File {
  const path = base.name;
  const overrides: Record<string, (...args: AnyArgs) => unknown> = {
    async save(data: Buffer | string, options: {contentType?: string; metadata?: {contentType?: string; cacheControl?: string}} = {}) {
      if ((await writeStore(path)) === 'r2') {
        const contentType = options.contentType ?? options.metadata?.contentType, cacheControl = options.metadata?.cacheControl;
        try {
          await r2Put(path, typeof data === 'string' ? data : new Uint8Array(data), {contentType, cacheControl, bucket: bucketName()});
          await register(path, {size: typeof data === 'string' ? Buffer.byteLength(data) : data.length, contentType, cacheControl});
          return;
        } catch (error) {
          console.warn('R2 save failed, using Firebase', (error as Error).message);
          await unregister(path).catch(() => {});
        }
      } else if (cache.get(path)?.store === 'r2' || (await storeOf(path)) === 'r2') await unregister(path).catch(() => {});
      return base.save(data, options as never);
    },
    async delete(options: {ignoreNotFound?: boolean} = {}) {
      if ((await storeOf(path)) === 'r2') {
        await r2Delete(path, bucketName());
        await unregister(path);
        await base.delete({ignoreNotFound: true}).catch(() => {});
        return [{}];
      }
      return base.delete(options as never);
    },
    async download(options: {start?: number; end?: number} = {}) {
      if ((await storeOf(path)) !== 'r2') return base.download(options as never);
      const response = await r2Get(path, {start: options.start, end: options.end, bucket: bucketName()});
      return [Buffer.from(await response.arrayBuffer())];
    },
    async exists() {
      if ((await storeOf(path)) !== 'r2') return base.exists();
      return [Boolean(await r2Head(path, bucketName()))];
    },
    async getMetadata() {
      if ((await storeOf(path)) !== 'r2') return base.getMetadata();
      const head = await r2Head(path, bucketName());
      if (!head) {const error = new Error('No such object') as Error & {code: number}; error.code = 404; throw error;}
      // Firebase reports size as a string; callers already Number() it.
      return [{name: path, size: String(head.size), contentType: head.contentType, generation: head.etag, etag: head.etag, updated: head.updated, cacheControl: head.cacheControl, metadata: {}}];
    },
    async setMetadata(metadata: {cacheControl?: string} = {}) {
      if ((await storeOf(path)) !== 'r2') return base.setMetadata(metadata as never);
      // Download tokens do not exist on R2; cache headers are applied when a read link is signed.
      if (metadata.cacheControl) await pg()`update ourclass.files set cache_control = ${metadata.cacheControl} where path = ${path}`.catch(() => {});
      return [{}];
    },
    async getSignedUrl(options: {action: string; expires: unknown; accessibleAt?: unknown; responseDisposition?: string; contentType?: string; extensionHeaders?: Record<string, string>}) {
      if (options.action === 'write') {
        const size = Number(options.extensionHeaders?.['content-length']);
        if (Number.isFinite(size) && size >= 0 && options.contentType && (await writeStore(path)) === 'r2') {
          try {
            await register(path, {size, contentType: options.contentType});
            const seconds = Math.max(60, Math.min(7 * 86400, (toDate(options.expires).getTime() - Date.now()) / 1000));
            return [await r2UploadUrl(path, {size, contentType: options.contentType, seconds, bucket: bucketName()})];
          } catch (error) {console.warn('R2 upload link failed, using Firebase', (error as Error).message); await unregister(path).catch(() => {});}
        }
        return base.getSignedUrl(options as never);
      }
      if ((await storeOf(path)) !== 'r2') return base.getSignedUrl(options as never);
      const accessibleAt = options.accessibleAt ? toDate(options.accessibleAt) : new Date(), expires = toDate(options.expires);
      return [await r2ReadUrl(path, {accessibleAt, expires, responseDisposition: options.responseDisposition, bucket: bucketName()})];
    },
    async createResumableUpload(options: {metadata?: {contentType?: string; contentLength?: number; cacheControl?: string}} = {}) {
      const size = Number(options.metadata?.contentLength), contentType = options.metadata?.contentType;
      if (Number.isFinite(size) && contentType && (await writeStore(path)) === 'r2') {
        try {
          await register(path, {size, contentType, cacheControl: options.metadata?.cacheControl});
          return [await r2UploadUrl(path, {size, contentType, seconds: UPLOAD_SECONDS, bucket: bucketName()})];
        } catch (error) {console.warn('R2 upload link failed, using Firebase', (error as Error).message); await unregister(path).catch(() => {});}
      }
      return base.createResumableUpload(options as never);
    },
    createReadStream(options: {start?: number; end?: number} = {}) {
      const out = new PassThrough();
      void (async () => {
        try {
          if ((await storeOf(path)) !== 'r2') {base.createReadStream(options as never).on('error', error => out.destroy(error)).pipe(out); return;}
          const response = await r2Get(path, {...options, bucket: bucketName()});
          Readable.fromWeb(response.body as never).on('error', error => out.destroy(error)).pipe(out);
        } catch (error) {out.destroy(error as Error);}
      })();
      return out;
    },
    createWriteStream(options: unknown) {
      // Only generated Firebase-only files stream out; a stream never lands in R2.
      if (!firebaseOnly(path)) void unregister(path).catch(() => {});
      return base.createWriteStream(options as never);
    },
    async copy(destination: string | File, options?: unknown) {
      const target = typeof destination === 'string' ? destination : destination.name;
      if ((await storeOf(path)) !== 'r2' && (await writeStore(target)) === 'firebase') return base.copy(destination as never, options as never);
      const [bytes] = await (wrapped.download as unknown as () => Promise<[Buffer]>)();
      const [meta] = await (wrapped.getMetadata as unknown as () => Promise<[{contentType?: string; cacheControl?: string}]>)();
      await bucketRef().file(target).save(bytes, {contentType: meta.contentType, metadata: {cacheControl: meta.cacheControl ?? await cacheControlOf(path)}});
      return [bucketRef().file(target)];
    },
  };
  const wrapped = new Proxy(base, {
    get(target, key, receiver) {
      if (typeof key === 'string' && key in overrides) return overrides[key];
      const value = Reflect.get(target, key, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as File & Record<string, unknown>;
  return wrapped;
}

/** The Firebase bucket wrapped so new files go to R2 and old files keep reading from Firebase. */
export function hybridBucket(firebase: () => Bucket): Bucket {
  const real = firebase();
  const self: Bucket = new Proxy(real, {
    get(target, key, receiver) {
      if (key === 'file') return (name: string, options?: unknown) => wrapFile(target.file(name, options as never), () => self);
      const value = Reflect.get(target, key, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return self;
}
