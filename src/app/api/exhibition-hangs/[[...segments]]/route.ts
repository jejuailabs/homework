import {handleExhibitionHang} from '@/modules/exhibition-hang/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// A round hangs up to six stored photos, or reads the names on ten; no photo passes through this route.
export const maxDuration = 120;
type RouteContext = {params: Promise<{segments?: string[]}>};
export async function GET(request: Request, context: RouteContext) {return handleExhibitionHang(request, (await context.params).segments || []);}
export async function POST(request: Request, context: RouteContext) {return handleExhibitionHang(request, (await context.params).segments || []);}
