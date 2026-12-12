import 'server-only';
import {NextResponse} from 'next/server';
import {assertOrigin, requireTeacher} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/policy';
import {attachmentTexts, attachmentsAvailable, teacherAiText} from '@/modules/attachments/server';
import {workspaceAllowed} from '@/modules/teacher-workspace/policy';
import {runAction} from './actions';
import {MAX_FILE_IDS} from './plan';
import {StudioInputError} from './policy';

/**
 * 평어생성기 HTTP 경계. 시험 중이라 관리자와 PYEONGEO_STUDIO_ALLOW(쉼표로 나눈 이메일·uid)에 든 계정만 연다.
 * 저장하지 않는다: 입력·초안은 교사 화면에만 남고, 서버에는 AI 사용량 기록만 남는다.
 * PYEONGEO_STUDIO_DISABLED=true 로 끈다. 모든 교사에게 열 때는 PYEONGEO_STUDIO_MODE=all.
 */
export const studioOpenFor = (ctx: {uid: string; email?: string | null; role: string; viewedBy?: string}) =>
  workspaceAllowed(ctx, {killSwitch: process.env.PYEONGEO_STUDIO_DISABLED, mode: process.env.PYEONGEO_STUDIO_MODE, allow: process.env.PYEONGEO_STUDIO_ALLOW});
const MAX_BODY = 300_000;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
async function input(request: Request) {
  const raw = await request.text();
  // 붙여 넣은 계획(15만 자)과 30건 넘는 평가 목록이 오갈 수 있게 넉넉히 둔다.
  if (raw.length > MAX_BODY) throw new ApiError(413, '내용이 너무 커요. 붙여 넣은 글이나 학생 메모를 나눠서 넣어 주세요.');
  try {const data = JSON.parse(raw || '{}'); if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}

export async function handlePyeongeoStudio(request: Request, segments: string[]) {
  try {
    if (request.method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request), open = studioOpenFor(ctx);
    const [action] = segments;
    // 메뉴 표시용: 열린 계정인지만 알려 준다.
    if (request.method === 'GET' && action === 'status' && segments.length === 1) return json({available: open, ai: open && attachmentsAvailable()});
    if (!open) throw new ApiError(403, '아직 준비 중인 기능이에요.', 'STUDIO_CLOSED');
    if (request.method === 'POST' && segments.length === 1) {
      if (!attachmentsAvailable()) throw new ApiError(503, '평어를 지금은 만들 수 없어요.', 'AI_UNAVAILABLE');
      const result = await runAction(action, await input(request),
        (instructions, material, options) => teacherAiText(ctx.uid, `pyeongeo-studio-${action}`, instructions, material, options),
        async ids => (await attachmentTexts(ctx.uid, ids, MAX_FILE_IDS, {full: true})).map(file => ({name: file.name, text: file.text})));
      if (result) return json(result);
    }
    throw new ApiError(404, '찾을 수 없어요.');
  } catch (error) {
    if (error instanceof StudioInputError) return json({error: error.message, code: 'INPUT_INVALID'}, 400);
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status ?? 400);
    console.error('[pyeongeo-studio]', error instanceof Error ? error.message : 'unknown');
    return json({error: '초안을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
