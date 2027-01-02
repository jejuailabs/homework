import 'server-only';
import {createHash} from 'node:crypto';
import {db} from '@/lib/server/admin';
import {BOARD_POST_LIMIT, changedReaction} from '@/lib/server/participation-policy';
import {ApiError} from '@/lib/server/policy';
import type {TaskDoc, WorkDoc} from './policy';

/** 완성한 그림을 참여보드에 아이 이름으로 한 장씩 올린다. 숙제가 보드에 올라가는 것과 같은 모양이고, 다시 낸 그림은 같은 글의 사진만 바뀐다. */
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export async function postWorks(task: TaskDoc & {id: string}, boardId: string, works: (WorkDoc & {id: string})[]) {
  const boardRef = db().doc(`participationBoards/${boardId}`); let posted = 0;
  // 보드의 글 수를 함께 고치므로 한 사람씩 차례로 올린다.
  for (const work of works) {
    const student = (await db().doc(`classes/${task.classId}/students/${work.studentId}`).get()).data();
    if (!student) continue;
    const person = {authorUid: student.authUid || `former-${work.studentId}`, authorRole: 'student', authorName: student.name || '우리 반 작가', authorCharacter: student.character || 'cat', authorStudentId: work.studentId, authorNumber: student.number || 0};
    const postRef = boardRef.collection('posts').doc(hash(`coloring:${task.id}:${work.studentId}`)), personRef = boardRef.collection('participants').doc(hash(person.authorUid));
    const attachments = [{id: work.imageId, name: `${task.title}.jpg`, contentType: 'image/jpeg', size: 0, kind: 'image', path: work.image, ...(work.thumb ? {thumbnailPath: work.thumb} : {})}];
    await db().runTransaction(async tx => {
      const [board, previous, participation] = await Promise.all([tx.get(boardRef), tx.get(postRef), tx.get(personRef)]), fresh = board.data(), stamp = new Date().toISOString();
      if (!fresh || fresh.ownerUid !== task.ownerUid || fresh.classId !== task.classId) throw new ApiError(404, '참여보드를 찾을 수 없어요.', 'NOT_FOUND');
      // 선생님이 지운 글은 다시 살리지 않는다.
      if (previous.exists) {if (!previous.data()?.deleted) {tx.update(postRef, {attachments, version: (previous.data()?.version || 1) + 1, updatedAt: stamp}); tx.update(boardRef, {updatedAt: stamp});} return;}
      if ((fresh.postCount || 0) >= BOARD_POST_LIMIT) throw new ApiError(409, '참여보드가 가득 찼어요.', 'BOARD_FULL');
      const placement = (fresh.postSequence || 0) % BOARD_POST_LIMIT, first = !(participation.data()?.postCount || participation.data()?.commentCount);
      tx.create(postRef, {title: task.title, body: '', attachments, ...person, sourceAnonymous: false, source: {kind: 'coloring', taskId: task.id}, sectionId: '', color: fresh.theme, link: '', x: 18 + (placement % 4) * 320, y: 18 + Math.floor(placement / 4) * 600, location: null, poll: null, status: 'published', pinned: false, order: Date.now(), reactionCounts: changedReaction(), commentCount: 0, totalCommentWrites: 0, deleted: false, version: 1, createdAt: stamp, updatedAt: stamp});
      tx.set(personRef, {...person, postCount: (participation.data()?.postCount || 0) + 1, commentCount: participation.data()?.commentCount || 0, updatedAt: stamp});
      tx.update(boardRef, {postCount: (fresh.postCount || 0) + 1, postSequence: (fresh.postSequence || 0) + 1, participantCount: (fresh.participantCount || 0) + (first ? 1 : 0), updatedAt: stamp});
    });
    await db().doc(`coloringWorks/${work.id}`).update({posted: {boardId, imageId: work.imageId}});
    posted += 1;
  }
  return posted;
}
