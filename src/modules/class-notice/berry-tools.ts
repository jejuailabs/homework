import 'server-only';
import {ApiError} from '@/lib/server/policy';
import {BerryError, maskNames, studentLabel} from '@/modules/berry-connector/policy';
import type {BearerContext, McpTool} from '@/modules/berry-connector/types';
import {noticeOpenFor} from './access';
import {KIND_LABELS, NoticeError, timeLabel} from './policy';
import {classNotices} from './server';

/** 알림장 메뉴의 베리 읽기 도구. 쓰기는 berry-connector/manage-tools.ts의 manage_notice(확인 카드)가 한다. */
export const NOTICE_TOOLS: McpTool[] = [
  {name: 'list_notices', scope: 'classroom:read', description: '학급 알림장을 날짜 최신순으로 돌려줍니다: 번호(number)가 붙은 항목, 준비물·숙제 구분, 예약 여부, 확인한 학생 수와 아직 안 본 학생(unread). notice_id와 항목 번호는 manage_notice edit·delete에 씁니다. from·to를 비우면 최근 2주와 앞으로 일주일.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, from: {type: 'string', description: 'YYYY-MM-DD'}, to: {type: 'string', description: 'YYYY-MM-DD'}, reveal_names: {type: 'boolean', description: '실명 반환. names 권한이 있어야 동작합니다.'}}, required: ['class_id'], additionalProperties: false}},
];
/** 아직 열리지 않은 선생님에게는 숨기는 도구. */
export const NOTICE_TOOL_NAMES = new Set([...NOTICE_TOOLS.map(tool => tool.name), 'manage_notice']);
export async function assertNoticeOpen(ctx: BearerContext) {
  if (!await noticeOpenFor(ctx.uid, ctx.role)) throw new BerryError('알림장 메뉴는 아직 열리지 않았어요.', 403, 'forbidden');
}
/** 알림장 쪽 오류를 베리가 읽는 오류로 바꾼다. */
export async function noticeCall<T>(run: () => Promise<T> | T): Promise<T> {
  try {return await run();} catch (error) {
    if (error instanceof NoticeError) throw new BerryError(error.message);
    if (error instanceof ApiError) throw new BerryError(error.message, error.status === 404 ? 404 : 400, error.status === 404 ? 'not_found' : 'invalid_request');
    throw error;
  }
}

export async function callNoticeTool(name: string, args: Record<string, unknown>, ctx: BearerContext) {
  await assertNoticeOpen(ctx);
  if (name !== 'list_notices') throw new BerryError(`알 수 없는 도구예요: ${name}`, 404, 'not_found');
  const board = await noticeCall(() => classNotices(ctx.uid, args.class_id, args.from, args.to)), pupils = new Map(board.students.map(student => [student.id, student]));
  return {
    class_id: board.class.id, class: board.class.name, from: board.from, to: board.to, total: board.notices.length, link: `/teacher/notices?classId=${board.class.id}`,
    notices: board.notices.slice(0, 20).map(notice => ({
      notice_id: notice.id, date: notice.date, state: notice.published ? '보임' : `예약(${timeLabel(notice.publishAt)})`, for_whole_class: !notice.targetStudentIds, edited: !!notice.editedAt,
      items: notice.items.map((item, index) => ({number: index + 1, kind: KIND_LABELS[item.kind], text: maskNames(item.text, board.students)})), files: notice.files.length,
      ...(notice.published ? {confirmed: notice.reads.read, recipients: notice.reads.total, unread: notice.reads.unread.map(studentId => studentLabel(pupils.get(studentId)!, ctx.scopes, args.reveal_names))} : {}),
    })),
  };
}
