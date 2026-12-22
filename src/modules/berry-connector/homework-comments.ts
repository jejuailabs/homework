import type {CommentDraft} from '@/lib/server/homework-comments-policy';
import {BerryError, alias} from './policy';

/** comments: the teacher's own wording per student number, sent when only some drafts change. */
export function commentEdits(value: unknown): Map<number, string> {
  if (value === undefined) return new Map();
  if (!Array.isArray(value)) throw new BerryError('comments는 [{student_number, comment}]로 보내 주세요.');
  const edits = new Map<number, string>();
  for (const row of value) {
    const number = Number(row?.student_number), comment = typeof row?.comment === 'string' ? row.comment.trim() : '';
    if (!Number.isInteger(number) || number < 1 || !comment || comment.length > 1000) throw new BerryError('comments의 학생 번호와 코멘트(1000자 이내)를 확인해 주세요.');
    if (edits.has(number)) throw new BerryError(`${alias(number)}의 코멘트가 두 번 들어 있어요.`);
    edits.set(number, comment);
  }
  return edits;
}

export type CommentTarget = {number: number; studentId: string; attemptId: string; reviewed: boolean; edited: boolean; readable: boolean; partial: boolean; draft?: CommentDraft};
/**
 * The card and exactly what it saves. Only pupils with a comment are published; everyone else is named so nobody is
 * silently skipped. The transcription is never part of the card: Berry's brain keeps cards, not pupils' work.
 */
export function commentPlanView(targets: readonly CommentTarget[], homeworkLink: string) {
  const items: {studentId: string; attemptId: string; feedback: string}[] = [], comments: {student: string; comment: string; check?: string; link: string}[] = [];
  const unread: string[] = [], look: string[] = [], other: string[] = [], failed: string[] = [];
  let again = 0;
  for (const target of targets) {
    const student = alias(target.number), {draft} = target;
    if (draft?.comment) {
      const check = target.edited ? '' : draft.status === 'check' ? '글씨나 내용 일부가 확실하지 않아요. 제출물을 확인해 주세요.' : target.partial ? '첨부 일부는 읽지 못하고 썼어요.' : '';
      items.push({studentId: target.studentId, attemptId: target.attemptId, feedback: draft.comment});
      comments.push({student, comment: draft.comment, ...(check ? {check} : {}), link: `${homeworkLink}&studentId=${target.studentId}`});
      if (target.reviewed) again++;
    } else (draft?.status === 'teacher' ? look : draft ? unread : target.readable ? failed : other).push(student);
  }
  const line = (label: string, names: string[]) => names.length ? [`${label}: ${names.join(', ')}`] : [];
  const leftOut = [...line('선생님이 직접 봐 주세요', look), ...line('읽지 못해 뺐어요', unread), ...line('글·사진이 없어 뺐어요', other), ...line('초안을 만들지 못했어요', failed)].join('\n') || null;
  const note = `AI가 쓴 초안이에요. 발행하면 학생 화면에 바로 보이고 검사 완료가 돼요(1명마다 보말, 처음 1회).${again ? ` 이미 검사한 ${again}명은 전에 쓴 피드백이 바뀌어요.` : ''} 고칠 학생은 번호와 함께 베리에게 말해 주세요.`;
  return {view: {count: items.length, comments, left_out: leftOut, note}, items};
}
