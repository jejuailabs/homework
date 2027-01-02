import 'server-only';
import {ApiError} from '@/lib/server/policy';
import {BerryError, studentLabel} from '@/modules/berry-connector/policy';
import type {BearerContext, McpTool} from '@/modules/berry-connector/types';
import {ColoringError} from './policy';
import {bookCatalog, classTasks, coloringOpen, quotaFor, sheetSummaries, taskProgress} from './server';

/**
 * 컬러링 메뉴의 베리 읽기 도구. 쓰기는 berry-connector/manage-tools.ts의 manage_coloring(확인 카드)이 한다.
 * 아이들 그림은 베리에게 주지 않는다. 얼마나 칠했는지, 냈는지, 걸렸는지만 준다.
 */
export const COLORING_TOOLS: McpTool[] = [
  {name: 'list_colorings', scope: 'classroom:read', description: '컬러링 도안과 진행. class_id 없이 부르면 선생님이 만든 도안(sheets), 기본 도안 53장의 book_id(book), 남은 AI 도안 수. class_id를 주면 그 반에 나눠 준 컬러링과 시작·완성한 학생 수. coloring_id까지 주면 학생별 칠한 정도(%)와 완성·전시 여부, 아직 시작하지 않은 학생. 학생 그림은 주지 않습니다.', inputSchema: {type: 'object', properties: {class_id: {type: 'string'}, coloring_id: {type: 'string'}, reveal_names: {type: 'boolean'}}, additionalProperties: false}},
];
export const COLORING_TOOL_NAMES = new Set([...COLORING_TOOLS.map(tool => tool.name), 'manage_coloring']);
export const coloringLink = (query: Record<string, string> = {}) => `/teacher/coloring${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`;
export function assertColoringOpen() {if (!coloringOpen()) throw new BerryError('컬러링 메뉴는 지금 닫혀 있어요.', 403, 'forbidden');}
/** 컬러링 쪽 오류를 베리가 읽는 오류로 바꾼다. */
export async function coloringCall<T>(run: () => Promise<T> | T): Promise<T> {
  try {return await run();} catch (error) {
    if (error instanceof ColoringError) throw new BerryError(error.message);
    if (error instanceof ApiError) throw new BerryError(error.message, error.status === 404 ? 404 : 400, error.status === 404 ? 'not_found' : 'invalid_request');
    throw error;
  }
}
const METHOD = {ai: 'AI 선그림', simple: '빠른 색칠판'} as const, STATE = {waiting: '사진만 있음', drawing: '그리는 중', ready: '완성', failed: '만들지 못함'} as const;

export async function callColoringTool(name: string, args: Record<string, unknown>, ctx: BearerContext) {
  assertColoringOpen();
  if (name !== 'list_colorings') throw new BerryError(`알 수 없는 도구예요: ${name}`, 404, 'not_found');
  if (args.coloring_id !== undefined) {
    const {cls, task, students} = await coloringCall(() => taskProgress(ctx.uid, args.coloring_id)), label = (student: {number: number; name: string}) => studentLabel(student, ctx.scopes, args.reveal_names);
    return {
      class_id: cls.id, class: cls.name, coloring_id: task.id, title: task.title, state: task.status === 'open' ? '칠하는 중' : '마침', link: coloringLink({classId: cls.id, task: task.id}),
      students: students.length, done: students.filter(row => row.done).length, waiting_to_hang: students.filter(row => row.done && !row.hung).length, room: task.room?.title ?? null, board: task.board?.title ?? null,
      not_started: students.filter(row => !row.started).map(label), progress: students.filter(row => row.started).map(row => ({student: label(row), percent: row.progress, done: row.done, hung: row.hung})),
    };
  }
  if (args.class_id !== undefined) {
    const list = await coloringCall(() => classTasks(ctx.uid, args.class_id));
    return {class_id: list.class.id, class: list.class.name, students: list.students, link: coloringLink({classId: list.class.id}), colorings: list.tasks.slice(0, 20).map(task => ({coloring_id: task.id, title: task.title, state: task.status === 'open' ? '칠하는 중' : '마침', started: task.started, done: task.done, room: task.room?.title ?? null, board: task.board?.title ?? null, given: task.createdAt.slice(0, 10), link: coloringLink({classId: list.class.id, task: task.id})}))};
  }
  const [sheets, quota] = await coloringCall(() => Promise.all([sheetSummaries(ctx.uid), quotaFor(ctx.uid)]));
  return {
    link: coloringLink(), ai_sheets: {left: quota.left, of: quota.limit},
    sheets: sheets.slice(0, 20).map(sheet => ({sheet_id: sheet.id, title: sheet.title, state: STATE[sheet.status], made_by: sheet.method ? METHOD[sheet.method] : null, cells: sheet.cells, error: sheet.error, link: coloringLink({sheet: sheet.id})})),
    book: bookCatalog().map(book => ({name: book.name, pages: book.pages.map(page => ({book_id: page.id, title: page.title}))})),
  };
}
