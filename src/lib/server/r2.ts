import 'server-only';
import {AwsClient} from 'aws4fetch';

/** Videos use R2_BUCKET; teacher attachments pass their own bucket (R2_ATTACHMENTS_BUCKET). One key covers both. */
function connection(bucket = process.env.R2_BUCKET) {
  const {R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey} = process.env;
  if (!account || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {client: new AwsClient({accessKeyId, secretAccessKey, service: 's3', region: 'auto'}), base: `https://${account}.r2.cloudflarestorage.com/${bucket}/`};
}
export const r2Configured = (bucket?: string) => !!connection(bucket);

function required(bucket?: string) {
  const value = connection(bucket);
  if (!value) throw new Error('R2_NOT_CONFIGURED');
  return value;
}
const objectUrl = (base: string, path: string) => new URL(base + path.split('/').map(encodeURIComponent).join('/'));
const amzDate = (at: Date) => at.toISOString().replace(/[:-]|\.\d{3}/g, '');

/** Signs from the start of the window so a repeat view gets the same URL and the browser cache still works. */
export async function r2ReadUrl(path: string, {accessibleAt, expires, responseDisposition, bucket}: {accessibleAt: Date; expires: Date; responseDisposition?: string; bucket?: string}) {
  const {client, base} = required(bucket), url = objectUrl(base, path);
  url.searchParams.set('X-Amz-Expires', String(Math.floor((expires.getTime() - accessibleAt.getTime()) / 1000)));
  if (responseDisposition) url.searchParams.set('response-content-disposition', responseDisposition);
  const signed = await client.sign(url.toString(), {aws: {signQuery: true, datetime: amzDate(accessibleAt)}});
  return signed.url;
}

/**
 * A browser upload address. Size and type are part of the signature, so R2 refuses any other body (checked against
 * the live bucket 2026-12-05: a different length or type gets 403). The bucket's CORS must allow PUT from the site.
 */
export async function r2UploadUrl(path: string, {size, contentType, seconds, bucket}: {size: number; contentType: string; seconds: number; bucket?: string}) {
  const {client, base} = required(bucket), url = objectUrl(base, path);
  url.searchParams.set('X-Amz-Expires', String(Math.floor(seconds)));
  const signed = await client.sign(url.toString(), {method: 'PUT', headers: {'content-length': String(size), 'content-type': contentType}, aws: {signQuery: true, allHeaders: true}});
  return signed.url;
}

export async function r2Exists(path: string, bucket?: string) {
  const {client, base} = required(bucket), response = await client.fetch(objectUrl(base, path).toString(), {method: 'HEAD'});
  if (response.ok) return true;
  if (response.status === 404) return false;
  throw new Error(`R2_HEAD_${response.status}`);
}

export async function r2Download(path: string, bucket?: string) {
  const {client, base} = required(bucket), response = await client.fetch(objectUrl(base, path).toString());
  if (!response.ok) {await response.body?.cancel(); throw new Error(`R2_GET_${response.status}`);}
  return new Uint8Array(await response.arrayBuffer());
}

export async function r2Delete(path: string, bucket?: string) {
  const {client, base} = required(bucket), response = await client.fetch(objectUrl(base, path).toString(), {method: 'DELETE'});
  if (!response.ok && response.status !== 404) throw new Error(`R2_DELETE_${response.status}`);
}

/** The bucket that holds every new uploaded file (shared with teacher attachments; CORS allows PUT from the site). */
export const r2FilesBucket = () => process.env.R2_FILES_BUCKET?.trim() || process.env.R2_ATTACHMENTS_BUCKET?.trim() || '';

/** Same signing as r2UploadUrl with a fixed time, so a URL handed out earlier can be checked by signing it again. */
export async function r2UploadUrlAt(path: string, {size, contentType, seconds, bucket, datetime}: {size: number; contentType: string; seconds: number; bucket?: string; datetime: string}) {
  const {client, base} = required(bucket), url = objectUrl(base, path);
  url.searchParams.set('X-Amz-Expires', String(Math.floor(seconds)));
  const signed = await client.sign(url.toString(), {method: 'PUT', headers: {'content-length': String(size), 'content-type': contentType}, aws: {signQuery: true, allHeaders: true, datetime}});
  return signed.url;
}

/** The object path an R2 URL of this bucket points at, or null for any other address. */
export function r2PathOf(address: string, bucket?: string) {
  const value = connection(bucket);
  if (!value) return null;
  let url: URL; try {url = new URL(address);} catch {return null;}
  const base = new URL(value.base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
  return url.pathname.slice(base.pathname.length).split('/').map(decodeURIComponent).join('/');
}

export async function r2Put(path: string, body: Uint8Array | string, {contentType, cacheControl, bucket}: {contentType?: string; cacheControl?: string; bucket?: string}) {
  const {client, base} = required(bucket), headers: Record<string, string> = {};
  if (contentType) headers['content-type'] = contentType;
  if (cacheControl) headers['cache-control'] = cacheControl;
  const response = await client.fetch(objectUrl(base, path).toString(), {method: 'PUT', headers, body: typeof body === 'string' ? body : new Blob([body as BlobPart])});
  if (!response.ok) {await response.body?.cancel(); throw new Error(`R2_PUT_${response.status}`);}
}

export async function r2Head(path: string, bucket?: string) {
  const {client, base} = required(bucket), response = await client.fetch(objectUrl(base, path).toString(), {method: 'HEAD'});
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`R2_HEAD_${response.status}`);
  const h = response.headers;
  return {size: Number(h.get('content-length') ?? 0), contentType: h.get('content-type') ?? undefined, etag: (h.get('etag') ?? '').replace(/"/g, ''), updated: h.get('last-modified') ?? undefined, cacheControl: h.get('cache-control') ?? undefined};
}

/** A whole object or a byte range (end inclusive, like Firebase's download({start, end})). */
export async function r2Get(path: string, {start, end, bucket}: {start?: number; end?: number; bucket?: string} = {}) {
  const {client, base} = required(bucket), headers: Record<string, string> = {};
  if (start !== undefined || end !== undefined) headers.range = `bytes=${start ?? 0}-${end ?? ''}`;
  const response = await client.fetch(objectUrl(base, path).toString(), {headers});
  if (response.status === 404) {await response.body?.cancel(); const error = new Error('R2_GET_404') as Error & {code: number}; error.code = 404; throw error;}
  if (!response.ok) {await response.body?.cancel(); throw new Error(`R2_GET_${response.status}`);}
  return response;
}
