import 'server-only';
import {ApiError} from '@/lib/server/policy';
import {BerryError, studentLabel} from '@/modules/berry-connector/policy';
import type {BearerContext, McpTool} from '@/modules/berry-connector/types';
import {paperOpenFor} from './access';
import {PaperError, templateOf} from './policy';
import {classPapers, paperDetail} from './server';

/**
 * 롤링페이퍼 메뉴의 베리 읽기 도구. 쓰기는 berry-connector/manage-tools.ts의 manage_rolling_paper(확인 카드)가 한다.
 * 쪽지 내용은 아이들끼리 주고받는 편지라 베리에게 주지 않는다. 몇 장 썼는지·받았는지만 준다.
 */
export const PAPER_TOOLS: McpTool[] = [
  {name: 'list_rolling_papers', scope: 'classroom:read', description: '학급 롤링페이퍼 목록(제목·꾸미기 모양·쓰는 중/공개됨·쪽지 수). paper_id를 주면 그 판의 학생별 쓴 쪽지·받은 쪽지 수, 아직 하나도 못 받은 학생(empty), 친구 모두에게 쓴 학생 수, 선생님 한마디를 남긴 학생을 돌려줍니다. 쪽지 내용은 돌려주지 않습니다(학생끼리의 편지). paper_id는 manage_rolling_paper에 씁니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, paper_id: {type: 'string'}, reveal_names: {type: 'boolean', description: '실명 반환. names 권한이 있어야 동작합니다.'}}, required: ['class_id'], additionalProperties: false}},
];
/** 아직 열리지 않은 선생님에게는 숨기는 도구. */
export const PAPER_TOOL_NAMES = new Set([...PAPER_TOOLS.map(tool => tool.name), 'manage_rolling_paper']);
export async function assertPaperOpen(ctx: BearerContext) {
  if (!await paperOpenFor(ctx.uid, ctx.role)) throw new BerryError('롤링페이퍼 메뉴는 아직 열리지 않았어요.', 403, 'forbidden');
}
/** 롤링페이퍼 쪽 오류를 베리가 읽는 오류로 바꾼다. */
export async function paperCall<T>(run: () => Promise<T> | T): Promise<T> {
  try {return await run();} catch (error) {
    if (error instanceof PaperError) throw new BerryError(error.message);
    if (error instanceof ApiError) throw new BerryError(error.message, error.status === 404 ? 404 : 400, error.status === 404 ? 'not_found' : 'invalid_request');
    throw error;
  }
}
const stateLabel = (status: string) => status === 'revealed' ? '공개됨' : '쓰는 중';

export async function callPaperTool(name: string, args: Record<string, unknown>, ctx: BearerContext) {
  await assertPaperOpen(ctx);
  if (name !== 'list_rolling_papers') throw new BerryError(`알 수 없는 도구예요: ${name}`, 404, 'not_found');
  const list = await paperCall(() => classPapers(ctx.uid, args.class_id)), link = (paperId?: string) => `/teacher/rolling-paper?classId=${list.class.id}${paperId ? `&paper=${paperId}` : ''}`;
  if (args.paper_id === undefined) return {
    class_id: list.class.id, class: list.class.name, students: list.students.length, link: link(),
    papers: list.papers.slice(0, 20).map(paper => ({paper_id: paper.id, title: paper.title, template: templateOf(paper.template).name, state: stateLabel(paper.status), anonymous_allowed: paper.anonymous, notes: paper.noteCount, created: paper.createdAt.slice(0, 10), link: link(paper.id)})),
  };
  const detail = await paperCall(() => paperDetail(ctx.uid, args.paper_id));
  if (detail.class.id !== list.class.id) throw new BerryError('이 학급의 롤링페이퍼가 아니에요.', 404, 'not_found');
  const pupils = new Map(detail.students.map(student => [student.id, student])), label = (studentId: string) => studentLabel(pupils.get(studentId)!, ctx.scopes, args.reveal_names);
  const {progress} = detail;
  return {
    class_id: detail.class.id, class: detail.class.name, paper_id: detail.paper.id, title: detail.paper.title, template: templateOf(detail.paper.template).name, state: stateLabel(detail.paper.status), link: link(detail.paper.id),
    notes: progress.notes, possible: detail.students.length * progress.friends, finished_all_friends: progress.done,
    empty: progress.empty.map(label), hidden_notes: detail.notes.filter(note => note.hidden).length,
    students: progress.students.map(row => ({student: label(row.id), wrote: row.wrote, of: progress.friends, received: row.received, teacher_note: row.teacher})),
  };
}
