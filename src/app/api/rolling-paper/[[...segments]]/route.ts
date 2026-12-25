import {handleRollingPaper} from '@/modules/rolling-paper/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type RouteContext = {params: Promise<{segments?: string[]}>};
export async function GET(request: Request, context: RouteContext) {return handleRollingPaper(request, (await context.params).segments || []);}
export async function POST(request: Request, context: RouteContext) {return handleRollingPaper(request, (await context.params).segments || []);}
export async function PUT(request: Request, context: RouteContext) {return handleRollingPaper(request, (await context.params).segments || []);}
export async function PATCH(request: Request, context: RouteContext) {return handleRollingPaper(request, (await context.params).segments || []);}
export async function DELETE(request: Request, context: RouteContext) {return handleRollingPaper(request, (await context.params).segments || []);}
