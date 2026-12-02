import {handleReading} from '@/modules/reading-log/server';
export const runtime = 'nodejs', dynamic = 'force-dynamic', maxDuration = 60;
type RouteContext = {params: Promise<{segments?: string[]}>};
const run = async (request: Request, context: RouteContext) => handleReading(request, (await context.params).segments || []);
export {run as GET, run as POST, run as PATCH, run as DELETE};
