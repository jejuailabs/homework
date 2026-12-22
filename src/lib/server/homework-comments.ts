import 'server-only';
import sharp from 'sharp';
import {bucket, db} from './admin';
import {runMeteredAi} from './ai';
import {completedAiText, providerFailure, readBoundedJson} from './ai-policy';
import {ApiError} from './policy';
import {COMMENT_TOOL, commentRequest, commentResult, commentSources, reusableDraft, runUntil, sumUsage, type CommentDraft, type CommentSubmission} from './homework-comments-policy';

/**
 * Comment drafts for handed-in homework. Berry's brain waits 20 seconds for a tool, so a batch works against a clock:
 * every finished draft is stored under its submission at once, and a second call goes on with the ones still missing.
 * The transcription stays here (it never goes to the brain); pupils cannot read these documents.
 */
const WIDTH = 12, START_MS = 9_000, STOP_MS = 14_000, IMAGE_EDGE = 1536;
const MODEL = () => process.env.HOMEWORK_COMMENT_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
const draftRef = (assignmentId: string, row: CommentSubmission) => db().doc(`submissions/${assignmentId}_${row.studentId}/commentDrafts/${row.attemptId}`);

async function photo(path: string) {
  const [bytes] = await bucket().file(path).download();
  const jpeg = await sharp(bytes, {limitInputPixels: 60_000_000}).rotate().flatten({background: '#ffffff'}).resize({width: IMAGE_EDGE, height: IMAGE_EDGE, fit: 'inside', withoutEnlargement: true}).jpeg({quality: 82}).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

export type DraftBatch = {drafts: Map<string, CommentDraft>; pending: number; failed: string[]; made: number};
export async function draftHomeworkComments(uid: string, assignment: {id: string; classId: string; title: string; description: string; grade: string}, rows: CommentSubmission[], instruction?: string): Promise<DraftBatch> {
  const started = Date.now(), drafts = new Map<string, CommentDraft>(), failed: string[] = [];
  if (!rows.length) return {drafts, pending: 0, failed, made: 0};
  const saved = await db().getAll(...rows.map(row => draftRef(assignment.id, row)));
  const todo = rows.filter((row, index) => {
    const draft = saved[index].data() as Partial<CommentDraft> | undefined;
    if (!reusableDraft(draft, row.attemptId, instruction)) return true;
    drafts.set(row.studentId, draft); return false;
  });
  if (!todo.length) return {drafts, pending: 0, failed, made: 0};
  const model = MODEL(), payloads: unknown[] = [], signal = AbortSignal.timeout(STOP_MS);
  let cut = 0, made = 0, problem: unknown;
  const one = async (row: CommentSubmission) => {
    try {
      const {text, images} = commentSources(row);
      const pictures = await Promise.all(images.map(photo)).catch(() => null);
      // A photo that cannot be opened is the teacher's to look at; asking again would not help.
      const result = pictures ? await ask(model, {...assignment, instruction: instruction ?? '', text, images: pictures}, signal, payloads) : {status: 'unreadable' as const, comment: '', reading: ''};
      const draft: CommentDraft = {attemptId: row.attemptId, instruction: instruction ?? '', ...result};
      await draftRef(assignment.id, row).set({...draft, model, actorUid: uid, createdAt: new Date().toISOString()});
      drafts.set(row.studentId, draft); made++;
    } catch (error) {
      if (signal.aborted) cut++; else {problem ??= error; failed.push(row.studentId);}
    }
  };
  const left = await runMeteredAi(uid, COMMENT_TOOL, model, `${assignment.id}:${todo.map(row => row.attemptId).sort().join(',')}`, async observe => {
    const waiting = await runUntil(todo, WIDTH, started + START_MS, one);
    observe(sumUsage(payloads));
    if (!made && failed.length) throw problem;
    return waiting;
  }, assignment.classId);
  return {drafts, pending: left.length + cut, failed, made};
}

async function ask(model: string, input: Parameters<typeof commentRequest>[1], signal: AbortSignal, payloads: unknown[]) {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json'},
    body: JSON.stringify(commentRequest(model, input)), signal, cache: 'no-store',
  }).catch(error => {if (signal.aborted) throw error; throw new ApiError(503, 'AI 서비스에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'AI_UNAVAILABLE');});
  if (!response.ok) {await response.body?.cancel(); throw providerFailure(response.status);}
  const payload = await readBoundedJson(response, 256 * 1024);
  payloads.push(payload);
  return commentResult(completedAiText(payload));
}

/** The teacher's own wording for one pupil replaces the draft, and stays when the card is made again. */
export async function saveCommentText(uid: string, assignmentId: string, row: CommentSubmission, comment: string) {
  const ref = draftRef(assignmentId, row), old = (await ref.get()).data() as Partial<CommentDraft> | undefined;
  const draft: CommentDraft = {attemptId: row.attemptId, status: 'ok', comment, reading: old?.reading ?? '', instruction: old?.instruction ?? ''};
  await ref.set({...draft, edited: true, actorUid: uid, createdAt: new Date().toISOString()});
  return draft;
}
