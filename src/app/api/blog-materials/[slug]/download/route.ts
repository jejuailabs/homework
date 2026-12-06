import {NextResponse} from 'next/server';
import {FieldValue} from 'firebase-admin/firestore';
import {db} from '@/lib/server/admin';
import {assertOrigin, getContext} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/policy';
import {r2FilesBucket, r2ReadUrl} from '@/lib/server/r2';
import {fixtureEnabled} from '@/modules/blog/material-fixtures';
import {BLOG_COLLECTION, materialFiles, postBySlug} from '@/modules/blog/store';

// 자료실 download: a signed-in teacher gets a five-minute R2 address and the browser fetches the
// file straight from R2 (never through Vercel). Each download is logged with where the visit came from.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FROM = /^[a-z0-9_-]{1,32}$/;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});

/** RFC 5987 so Korean file names survive every browser. */
const disposition = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

type Ctx = {params: Promise<{slug: string}>};

export async function POST(request: Request, {params}: Ctx) {
  try {
    assertOrigin(request);
    const {slug} = await params;
    if (!SLUG.test(slug)) throw new ApiError(404, '자료를 찾을 수 없어요.', 'NOT_FOUND');
    const ctx = await getContext(request).catch(() => null);
    if (!ctx) throw new ApiError(401, 'Google 계정으로 로그인하면 바로 받을 수 있어요.', 'LOGIN_REQUIRED');
    if (ctx.role === 'student') throw new ApiError(403, '선생님 계정으로 로그인하면 받을 수 있어요.', 'TEACHER_ONLY');
    const [post, files] = await Promise.all([postBySlug(slug), materialFiles(slug)]);
    if (!post?.material || !files) throw new ApiError(404, '자료를 찾을 수 없어요.', 'NOT_FOUND');
    const body = await request.json().catch(() => ({})) as {from?: unknown};
    const from = typeof body.from === 'string' && FROM.test(body.from) ? body.from : 'direct';
    if (fixtureEnabled()) return json({url: null, fileName: post.material.fileName, fixture: true});
    const now = new Date();
    const url = await r2ReadUrl(files.fileKey, {accessibleAt: now, expires: new Date(now.getTime() + 5 * 60_000), responseDisposition: disposition(post.material.fileName), bucket: r2FilesBucket()});
    // The count is social proof on the page; the log is for the 유입별 통계. A failed write never blocks the download.
    await Promise.all([
      db().collection('blogMaterialDownloads').add({slug, uid: ctx.uid, from, at: now.toISOString()}),
      db().collection(BLOG_COLLECTION).doc(slug).update({'material.downloads': FieldValue.increment(1)}),
    ]).catch(error => console.error('[blog] download log failed', error instanceof Error ? error.message : error));
    return json({url, fileName: post.material.fileName});
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('[blog] download failed', error instanceof Error ? error.message : error);
    return json({error: '자료를 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
