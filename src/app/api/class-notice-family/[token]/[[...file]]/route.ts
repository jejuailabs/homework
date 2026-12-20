import {familyFile, familyNotices} from '@/modules/class-notice/family-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 로그인 없는 읽기 전용 주소: /{링크} 는 알림장 목록, /{링크}/{알림장}/{파일} 은 붙인 파일. */
export async function GET(request: Request, context: {params: Promise<{token: string; file?: string[]}>}) {
  const {token, file = []} = await context.params;
  if (!file.length) return familyNotices(request, token);
  return file.length === 2 ? familyFile(request, token, file[0], file[1]) : new Response(null, {status: 404});
}
