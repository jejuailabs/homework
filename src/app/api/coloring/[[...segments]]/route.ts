import {handleColoring} from '@/modules/coloring/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// 사진을 도안으로 바꾸는 일은 답을 보낸 뒤에 이어지고, AI가 그리는 데 길게는 2분 남짓 걸린다.
export const maxDuration = 240;
type RouteContext = {params: Promise<{segments?: string[]}>};
const run = async (request: Request, context: RouteContext) => handleColoring(request, (await context.params).segments || []);
export {run as GET, run as POST, run as PUT, run as PATCH, run as DELETE};
