import 'server-only';
import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server';
import {db} from './admin';
import {assertOrigin, requireTeacher} from './auth';
import {ApiError, canManageClass, id, text} from './policy';
import {exhibitionTheme} from './exhibition-policy';
import {writeDrawer} from '@/modules/class-book/drawer';
import {exhibitionRoomValue, exhibitSubmission, homeworkExhibitionRoom} from './homework-sync';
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
  if (value.exhibitionId) return homeworkExhibitionRoom(id(value.exhibitionId), assignment.classId, cls.ownerUid);
  const theme = value.newRoom?.theme === undefined ? undefined : exhibitionTheme(value.newRoom.theme);
  const title = text(value.newRoom?.title, '전시 이름', 120).trim(), key = id(value.newRoom?.requestId);
  const ref = db().doc(`exhibitions/hx_${createHash('sha256').update(`${cls.ownerUid}:${assignment.id}:${key}`).digest('hex').slice(0, 32)}`);
  await db().runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return;
    tx.create(ref, exhibitionRoomValue({title, description: '', classId: assignment.classId, cls, ownerUid: cls.ownerUid, theme}));
  });
  return {id: ref.id, title};
}

/** Also sets the works that now hang aside for the class book. They hang either way, so a failure is only told. */
async function intoDrawer(host: {ctx: {uid: string}; classId: string}, roomId: string, results: {id: string; outcome: string}[]) {
  const sent = new Set(results.filter(r => ['created', 'updated', 'existing'].includes(r.outcome)).map(r => r.id));
  if (!sent.size) return 0;
  try {
    const works = (await db().collection(`exhibitions/${roomId}/artworks`).get()).docs.filter(d => sent.has(d.data().source?.submissionId)).map(d => `${roomId}:${d.id}`);
    if (works.length) await writeDrawer(host, works, []);
    return works.length;
  } catch (error) {console.error('Homework into the book drawer failed', (error as {code?: string}).code || 'INTERNAL'); return -1;}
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
    const drawer = value.drawer === true ? await intoDrawer({ctx: {uid: cls.ownerUid}, classId: assignment.classId}, room.id, results) : undefined;
    return json({exhibition: room, results, ...(drawer === undefined ? {} : {drawer})});
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('Homework exhibit failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '전시실로 보내지 못했어요. 다시 시도해 주세요.'}, 500);
  }
}
