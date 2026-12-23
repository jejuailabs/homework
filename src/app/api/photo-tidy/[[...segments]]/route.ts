import {NextResponse} from 'next/server';
import {ApiError, id} from '@/lib/server/policy';
import {assertOrigin, requireTeacher} from '@/lib/server/auth';
import {readBoundedJson} from '@/lib/server/ai-policy';
import {bookHost, classList} from '@/modules/class-artbook/source';
import {classBookAllowed} from '@/modules/class-book/policy';
import {TidyInputError} from '@/modules/photo-tidy/policy';
import {apply, list, restore, scan, tryOut} from '@/modules/photo-tidy/server';

/** 사진 다듬기. Teachers only, own class only; opens and closes with 문집 만들기. */
export const runtime = 'nodejs', dynamic = 'force-dynamic', maxDuration = 60;
type Params = {params: Promise<{segments?: string[]}>};
const headers = {'Cache-Control': 'private,no-store'}, missing = () => new ApiError(404, '사진 다듬기를 찾을 수 없어요.');
const actions = {scan, look: tryOut, apply, restore};
async function handle(request: Request, context: Params) {
  try {
    if (request.method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request);
    if (!classBookAllowed(ctx.role)) throw missing();
    const {segments: s = []} = await context.params;
    if (!s.length && request.method === 'GET') return NextResponse.json({classes: await classList(ctx)}, {headers});
    if (!s.length || s.length > 2) throw missing();
    const host = await bookHost(request, id(s[0], '학급'));
    if (s.length === 1 && request.method === 'GET') return NextResponse.json(await list(host), {headers});
    const run = request.method === 'POST' && Object.hasOwn(actions, s[1]) ? actions[s[1] as keyof typeof actions] : null;
    if (!run) throw missing();
    const body = await readBoundedJson(request, 32_000);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, '다듬을 내용을 확인해 주세요.');
    return NextResponse.json(await run(host, body as Record<string, unknown>), {headers});
  } catch (error) {
    if (error instanceof TidyInputError) return NextResponse.json({error: error.message}, {status: 400, headers});
    if (error instanceof ApiError) return NextResponse.json({error: error.message, code: error.code}, {status: error.status, headers});
    console.error('[photo-tidy]', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({error: '잠시 후 다시 시도해 주세요.'}, {status: 500, headers});
  }
}
export const GET = handle, POST = handle;
