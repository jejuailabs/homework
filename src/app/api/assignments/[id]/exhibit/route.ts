import {handleHomeworkExhibit} from '@/lib/server/homework-exhibit';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export async function POST(request: Request, context: {params: Promise<{id: string}>}) {return handleHomeworkExhibit(request, (await context.params).id);}
