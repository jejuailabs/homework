import { handle } from '@/lib/server/api';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Up to ten photos are tidied after the answer (modules/photo-tidy/jobs.ts).
export const maxDuration = 240;
export async function POST(request: Request) { return handle(request, 'submission-finalize'); }
