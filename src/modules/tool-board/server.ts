import 'server-only';
import {NextResponse} from 'next/server';
import {readDoc, writeDoc} from '@/modules/data-store/server';
import {assertOrigin, requireTeacher} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/policy';
import {readBoundedJson} from '@/lib/server/ai-policy';
import {toolIds} from '@/lib/tool-catalog';
import {parseBoard} from './policy';

/** Only the layout is stored here. What a teacher types inside a tool (names, notes) stays where that tool keeps it. */
export async function toolBoard(request: Request) {
  try {
    if (request.method !== 'GET') assertOrigin(request);
    const ctx = await requireTeacher(request), path = `toolBoards/${ctx.uid}`, headers = {'Cache-Control': 'private, no-store'};
    if (request.method === 'PUT') {
      const board = parseBoard(await readBoundedJson(request, 60_000), toolIds);
      if (!board) throw new ApiError(400, '보드 모양을 확인해 주세요.');
      const updatedAt = new Date().toISOString();
      await writeDoc(path, {...board, updatedAt});
      return NextResponse.json({updatedAt}, {headers});
    }
    const saved = await readDoc(path, ctx);
    return NextResponse.json({board: parseBoard(saved, toolIds), updatedAt: typeof saved?.updatedAt === 'string' ? saved.updatedAt : ''}, {headers});
  } catch (error) {
    const known = error instanceof ApiError;
    return NextResponse.json({error: known ? error.message : '보드를 저장하지 못했어요.', code: known ? error.code : 'INTERNAL_ERROR'}, {status: known ? error.status : 500, headers: {'Cache-Control': 'no-store'}});
  }
}
