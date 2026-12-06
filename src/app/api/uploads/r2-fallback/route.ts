import {NextResponse} from 'next/server';
import {firebaseBucket} from '@/lib/server/admin';
import {unregister} from '@/lib/server/file-store';
import {pg} from '@/modules/data-store/pg';
import {r2FilesBucket, r2Head, r2PathOf, r2UploadUrlAt} from '@/lib/server/r2';
import {FILE_CACHE_CONTROL} from '@/lib/storage-cache';

const headers = {'Cache-Control': 'private,no-store'};
const fail = (status: number, error: string) => NextResponse.json({error}, {status, headers});

/**
 * The browser could not reach R2 (a school network blocking it). The R2 address itself is the permission: the server
 * signs it again from its parts and only an exact match, still in date, moves that one file to Firebase Storage.
 */
export async function POST(request: Request) {
  try {
    const {url, size, contentType} = await request.json() as {url?: unknown; size?: unknown; contentType?: unknown};
    if (typeof url !== 'string' || typeof contentType !== 'string' || !Number.isSafeInteger(size) || (size as number) < 0) return fail(400, 'BAD_INPUT');
    const bucket = r2FilesBucket(), path = r2PathOf(url, bucket);
    if (!path) return fail(400, 'NOT_R2');
    const given = new URL(url), datetime = given.searchParams.get('X-Amz-Date') ?? '', seconds = Number(given.searchParams.get('X-Amz-Expires'));
    const issued = Date.parse(datetime.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
    if (!Number.isFinite(issued) || !Number.isFinite(seconds) || issued + seconds * 1000 < Date.now()) return fail(403, 'EXPIRED');
    const again = new URL(await r2UploadUrlAt(path, {size: size as number, contentType, seconds, bucket, datetime}));
    if (again.searchParams.get('X-Amz-Signature') !== given.searchParams.get('X-Amz-Signature')) return fail(403, 'BAD_SIGNATURE');
    if (await r2Head(path, bucket).catch(() => null)) return NextResponse.json({done: true}, {headers});
    const row = await pg()`select cache_control from ourclass.files where path = ${path}`.catch(() => []);
    await unregister(path);
    const [uploadUrl] = await firebaseBucket().file(path).createResumableUpload({
      origin: request.headers.get('origin') ?? new URL(request.url).origin,
      metadata: {contentType, contentLength: size as number, cacheControl: (row[0]?.cache_control as string | undefined) ?? FILE_CACHE_CONTROL},
    });
    return NextResponse.json({uploadUrl}, {headers});
  } catch (error) {
    console.error('R2 fallback failed', (error as Error).message);
    return fail(500, 'FALLBACK_FAILED');
  }
}
