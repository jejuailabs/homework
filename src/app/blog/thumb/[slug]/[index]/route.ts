import {r2FilesBucket, r2ReadUrl} from '@/lib/server/r2';
import {FIXTURE_IMAGES, fixtureEnabled} from '@/modules/blog/material-fixtures';
import {MATERIAL_PREVIEWS} from '@/modules/blog/materials';
import {materialFiles} from '@/modules/blog/store';

// 자료실 thumbnail (0) and preview images (1..4). The images sit in private R2; this hands the
// browser a signed address that stays the same for a whole day, so the CDN and browsers cache it
// and the bytes never pass through Vercel.
export const runtime = 'nodejs';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = 86_400_000;

type Ctx = {params: Promise<{slug: string; index: string}>};

export async function GET(request: Request, {params}: Ctx) {
  const {slug, index: raw} = await params, index = Number(raw);
  if (!SLUG.test(slug) || !Number.isInteger(index) || index < 0 || index > MATERIAL_PREVIEWS) return new Response('Not found', {status: 404});
  if (fixtureEnabled()) return Response.redirect(new URL(FIXTURE_IMAGES[(slug.length + index) % FIXTURE_IMAGES.length], request.url), 302);
  try {
    const files = await materialFiles(slug);
    const key = index === 0 ? files?.thumbKey : files?.previewKeys[index - 1];
    if (!key) return new Response('Not found', {status: 404, headers: {'Cache-Control': 'public, max-age=300'}});
    const start = new Date(Math.floor(Date.now() / DAY) * DAY);
    const url = await r2ReadUrl(key, {accessibleAt: start, expires: new Date(start.getTime() + 7 * DAY), bucket: r2FilesBucket()});
    return new Response(null, {status: 302, headers: {Location: url, 'Cache-Control': 'public, max-age=3600, s-maxage=21600'}});
  } catch (error) {
    console.error('[blog] thumb failed', error instanceof Error ? error.message : error);
    return new Response('Unavailable', {status: 503, headers: {'Cache-Control': 'no-store'}});
  }
}
