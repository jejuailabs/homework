import {NextResponse} from 'next/server';
import {ApiError, id} from '@/lib/server/policy';
import {assertOrigin, requireTeacher} from '@/lib/server/auth';
import {readBoundedJson} from '@/lib/server/ai-policy';
import {bookHost, classList} from '@/modules/class-artbook/source';
import {BookInputError, classBookAllowed} from '@/modules/class-book/policy';
import {drawerCounts, drawerWorks, editDrawer} from '@/modules/class-book/drawer';
import {addFiles, finishAdded, removeAdded} from '@/modules/class-book/added';
import {createJob, deleteJob, downloadLink, drawerLook, home, jobList, preview, retryJob, savePicks, topicList, workViews} from '@/modules/class-book/server';

/** 문집 만들기 (print file and e-book). Teachers only; CLASS_BOOK_MODE can close it. */
export const runtime = 'nodejs', dynamic = 'force-dynamic', maxDuration = 60;
type Params = {params: Promise<{segments?: string[]}>};
const headers = {'Cache-Control': 'private,no-store'}, missing = () => new ApiError(404, '문집 기능을 찾을 수 없어요.');
async function body(request: Request) {
  const input = await readBoundedJson(request, 400_000);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400, '문집 설정을 확인해 주세요.');
  return input as Record<string, unknown>;
}
async function handle(request: Request, context: Params) {
  try {
    const method = request.method;
    if (method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request);
    if (!classBookAllowed(ctx.role)) throw missing();
    const {segments: s = []} = await context.params;
    if (!s.length && method === 'GET') return NextResponse.json({classes: await drawerCounts(ctx.uid, await classList(ctx))}, {headers});
    if (!s.length) throw missing();
    const host = await bookHost(request, id(s[0], '학급')), at = `${method} ${s.slice(1, 2)}${s.length > 2 ? '/one' : ''}${s.length > 3 ? '/' + s[3] : ''}`;
    if (s.length > 4) throw missing();
    let value: unknown;
    if (at === 'GET ') value = await home(host);
    else if (at === 'POST preview') value = await preview(host, (await body(request)).input);
    else if (at === 'GET topics') value = await topicList(host);
    else if (at === 'POST works') value = await workViews(host, (await body(request)).keys);
    else if (at === 'POST picks') value = await savePicks(host, (await body(request)).skip);
    else if (at === 'GET drawer') value = new URL(request.url).searchParams.has('look') ? await drawerLook(host) : {works: await drawerWorks(host)};
    else if (at === 'POST drawer') value = await editDrawer(host, await body(request));
    else if (at === 'POST added') value = await addFiles(host, await body(request), new URL(request.url).origin);
    else if (at === 'POST added/one/finish') value = await finishAdded(host, id(s[2]));
    else if (at === 'DELETE added/one') value = await removeAdded(host, id(s[2]));
    else if (at === 'GET jobs') value = await jobList(host);
    else if (at === 'POST jobs') value = await createJob(host, await body(request));
    else if (at === 'DELETE jobs/one') value = await deleteJob(host, id(s[2]));
    else if (at === 'POST jobs/one/retry') value = await retryJob(host, id(s[2]));
    else if (at === 'GET jobs/one/download') value = await downloadLink(host, id(s[2]), new URL(request.url).searchParams.get('file'));
    else throw missing();
    return NextResponse.json(value, {headers});
  } catch (error) {
    if (error instanceof BookInputError) return NextResponse.json({error: error.message}, {status: 400, headers});
    if (error instanceof ApiError) return NextResponse.json({error: error.message, code: error.code}, {status: error.status, headers});
    console.error('[class-book]', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({error: '잠시 후 다시 시도해 주세요.'}, {status: 500, headers});
  }
}
export const GET = handle, POST = handle, DELETE = handle;
