import 'server-only';
import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server';
import {db} from './admin';
import {assertOrigin, requireTeacher} from './auth';
import {ApiError, canManageClass, id, text} from './policy';
import {exhibitionRoomValue, exhibitSubmission} from './homework-sync';
import {exhibitSelection, type ExhibitOutcome} from './homework-sync-policy';

/**
 * "전시실로 보내기": a teacher hangs chosen homework in an exhibition at any time, linked or not, hidden or not.
 * The class book is made from exhibitions, so this is also how a homework gets into it.
 * The homework itself is never changed; the room keeps its own copy of the picture.
 */
type Data = Record<string, any>;
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});

async function input(request: Request): Promise<Data> {
  const raw = await request.text();
  let value: unknown;
  try {value = raw.length > 20_000 ? null : JSON.parse(raw);} catch {value = null;}
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, '입력 내용을 확인해 주세요.');
  return value as Data;
}

/** An existing room of this class, or a new one. The id comes from the request, so a retry never makes a second room. */
async function destination(assignment: Data, cls: Data, value: Data) {
  if (value.exhibitionId) {
    const room = await db().doc(`exhibitions/${id(value.exhibitionId)}`).get(), data = room.data();
    if (!data || data.classId !== assignment.classId || data.ownerUid !== cls.ownerUid) throw new ApiError(404, '같은 학급의 전시실을 선택해 주세요.', 'ROOM_NOT_FOUND');
    // Another homework fills this room by itself and would replace what is sent here.
    if (data.linkedAssignmentId && data.linkedAssignmentId !== assignment.id) throw new ApiError(409, '다른 숙제와 자동으로 이어진 전시실이에요. 다른 전시실을 골라 주세요.', 'ROOM_LINKED');
    return {id: room.id, title: String(data.title || '전시')};
  }
  const title = text(value.newRoom?.title, '전시 이름', 120).trim(), key = id(value.newRoom?.requestId);
  const ref = db().doc(`exhibitions/hx_${createHash('sha256').update(`${cls.ownerUid}:${assignment.id}:${key}`).digest('hex').slice(0, 32)}`);
  await db().runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return;
    tx.create(ref, exhibitionRoomValue({title, description: '', classId: assignment.classId, cls, ownerUid: cls.ownerUid}));
  });
  return {id: ref.id, title};
}

export async function handleHomeworkExhibit(request: Request, assignmentId: string) {
  try {
    assertOrigin(request);
    const ctx = await requireTeacher(request), doc = await db().doc(`assignments/${id(assignmentId)}`).get();
    if (!doc.exists) throw new ApiError(404, '과제를 찾을 수 없어요.', 'NOT_FOUND');
    const assignment: Data = {...doc.data(), id: doc.id}, cls = (await db().doc(`classes/${assignment.classId}`).get()).data();
    if (!cls || !canManageClass(ctx.role, ctx.uid, cls.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
    const value = await input(request), rows = exhibitSelection(value.submissions);
    if (typeof value.includeText !== 'boolean') throw new ApiError(400, '입력 내용을 확인해 주세요.');
    const room = await destination(assignment, cls, value), results: {id: string; outcome: ExhibitOutcome | 'changed' | 'full' | 'failed'}[] = [];
    // One after another: every artwork updates the same room and storage totals.
    for (const row of rows) {
      const answer = await db().doc(`submissions/${row.id}`).get(), submission = answer.data();
      if (!submission || submission.assignmentId !== assignment.id || submission.attemptId !== row.version) {results.push({id: row.id, outcome: 'changed'}); continue;}
      try {
        results.push({id: row.id, outcome: await exhibitSubmission(assignment, {...submission, id: answer.id}, room.id, value.includeText ? String(submission.text || '').slice(0, 2000) : '')});
      } catch (error) {
        const code = (error as ApiError).code;
        if (code !== 'ARTWORK_LIMIT' && code !== 'STORAGE_QUOTA') console.error('Homework exhibit failed', code || 'INTERNAL');
        results.push({id: row.id, outcome: code === 'ARTWORK_LIMIT' || code === 'STORAGE_QUOTA' ? 'full' : 'failed'});
      }
    }
    return json({exhibition: room, results});
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('Homework exhibit failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '전시실로 보내지 못했어요. 다시 시도해 주세요.'}, 500);
  }
}
