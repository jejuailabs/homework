import {handlePyeongeoPreview} from '@/modules/pyeongeo-studio/preview-server';
export const runtime = 'nodejs', dynamic = 'force-dynamic', maxDuration = 300;
type RouteContext = {params: Promise<{segments?: string[]}>};
/** 로컬 시험 화면 전용. 운영에서는 언제나 404. */
export async function POST(request: Request, context: RouteContext) {return handlePyeongeoPreview(request, (await context.params).segments || []);}
