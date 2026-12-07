import {handlePyeongeoStudio} from '@/modules/pyeongeo-studio/server';
export const runtime = 'nodejs', dynamic = 'force-dynamic', maxDuration = 300;
type RouteContext = {params: Promise<{segments?: string[]}>};
export async function GET(request: Request, context: RouteContext) {return handlePyeongeoStudio(request, (await context.params).segments || []);}
export async function POST(request: Request, context: RouteContext) {return handlePyeongeoStudio(request, (await context.params).segments || []);}
