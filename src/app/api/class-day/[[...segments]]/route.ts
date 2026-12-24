import {handleClassDay} from '@/modules/class-day/server';
export const runtime = 'nodejs', dynamic = 'force-dynamic';
type RouteContext = {params: Promise<{segments?: string[]}>};
export async function GET(request: Request, context: RouteContext) {return handleClassDay(request, (await context.params).segments || []);}
export async function POST(request: Request, context: RouteContext) {return handleClassDay(request, (await context.params).segments || []);}
