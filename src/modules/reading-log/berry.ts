import 'server-only';
import {createHash} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import {db} from '@/lib/server/admin';
import {runMeteredAi} from '@/lib/server/ai';
import {AiError, completedAiText, providerFailure, readBoundedJson} from '@/lib/server/ai-policy';
import {ApiError} from '@/lib/server/policy';
import {BERRY_INSTRUCTIONS, BERRY_MODES, LIMITS, OFFTOPIC_REPLY, SAFETY_REPLY, WRITE_FOR_ME_REPLY, acceptableReply, asksToWriteForThem, berryPrompt, clean, maskPersonal, obviousOffTopic, parseBerryOutput, safetyConcern, seoulToday} from './policy';
import type {BerryMessage, BerryMode, ReadingSettings} from './types';

/**
 * Reading Berry. Five layers keep the talk on the book:
 * 1) it only exists inside one book, started from fixed buttons; 2) the model sees only the book title and the child's own notes;
 * 3) the child's words are checked first (risk words, obvious off-topic, "write it for me", personal details, the provider's moderation);
 * 4) risk never reaches the model: a fixed reply is shown and the teacher gets an alert;
 * 5) the reply is checked again (moderation, length, links, essay shape) and a daily limit applies. The teacher can read every turn.
 */
type Scope = {classId: string; studentId: string; studentName: string; ownerUid: string; settings: ReadingSettings;
  bookRef: FirebaseFirestore.DocumentReference; book: {title: string; author: string; lastPage: number; totalPages: number | null}};
const MODEL = () => process.env.READING_BERRY_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
const MODERATION_MODEL = 'omni-moderation-latest';
const now = () => new Date().toISOString();
const hash = (...parts: string[]) => createHash('sha256').update(parts.join('|')).digest('hex');

/** 'risk' = the child may need an adult. 'blocked' = not for a reading buddy. Fails closed when the check itself fails. */
async function moderate(text: string): Promise<'ok' | 'risk' | 'blocked'> {
  if (!process.env.OPENAI_API_KEY) throw new AiError(503, '베리가 지금 쉬고 있어요. 나중에 다시 와 줘.', 'AI_NOT_CONFIGURED');
  const signal = AbortSignal.timeout(15_000);
  try {
    const response = await fetch('https://api.openai.com/v1/moderations', {method: 'POST', headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json'}, body: JSON.stringify({model: MODERATION_MODEL, input: text}), signal, cache: 'no-store'});
    if (!response.ok) {await response.body?.cancel(); throw providerFailure(response.status);}
    const payload = await readBoundedJson(response, 64 * 1024) as {results?: {categories?: Record<string, boolean>}[]};
    const flags = payload.results?.[0]?.categories;
    if (!flags) throw new AiError(502, '베리가 잠깐 헷갈렸어. 다시 물어봐 줘.', 'AI_INVALID_RESPONSE');
    if (flags['self-harm'] || flags['self-harm/intent'] || flags['self-harm/instructions']) return 'risk';
    // Plain story violence ("the wolf ate the pig") is normal in books, so only these categories block.
    if (flags.sexual || flags['sexual/minors'] || flags['hate/threatening'] || flags['harassment/threatening'] || flags['illicit/violent'] || flags['violence/graphic']) return 'blocked';
    return 'ok';
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new AiError(503, '베리가 지금 대답하기 어려워. 잠시 뒤에 다시 물어봐 줘.', 'AI_UNAVAILABLE');
  }
}

async function useOne(scope: Scope) {
  const ref = db().doc(`classes/${scope.classId}/students/${scope.studentId}/readingBerryUsage/${seoulToday()}`);
  return db().runTransaction(async tx => {
    const used = (await tx.get(ref)).data()?.count ?? 0;
    if (used >= scope.settings.berryDailyLimit) throw new ApiError(429, `오늘은 베리와 ${scope.settings.berryDailyLimit}번 이야기했어. 내일 또 만나!`, 'BERRY_DAILY_LIMIT');
    tx.set(ref, {count: used + 1, updatedAt: now()}, {merge: true});
    return scope.settings.berryDailyLimit - used - 1;
  });
}
async function alertTeacher(scope: Scope, reason: string, excerpt: string) {
  await db().collection(`classes/${scope.classId}/readingAlerts`).add({studentId: scope.studentId, studentName: scope.studentName, bookId: scope.bookRef.id, bookTitle: scope.book.title,
    reason, excerpt: excerpt.slice(0, 200), createdAt: now(), seen: false});
}
async function save(scope: Scope, role: 'child' | 'berry', text: string, mode: BerryMode, flag: BerryMessage['flag']): Promise<BerryMessage> {
  const createdAt = now(), ref = scope.bookRef.collection('berry').doc();
  await ref.set({role, text, mode, flag, createdAt});
  return {id: ref.id, role, text, mode, flag, createdAt};
}

async function askModel(scope: Scope, mode: BerryMode, message: string, turnId: string) {
  const [notes, history] = await Promise.all([
    scope.bookRef.collection('entries').orderBy('date', 'desc').limit(12).get(),
    scope.bookRef.collection('berry').orderBy('createdAt', 'desc').limit(10).get(),
  ]);
  const prompt = berryPrompt(mode, scope.book, notes.docs.map(doc => ({date: doc.data().date, pageFrom: doc.data().pageFrom ?? null, pageTo: doc.data().pageTo ?? null, text: maskPersonal(String(doc.data().text || ''))})),
    history.docs.reverse().filter(doc => !doc.data().flag).map(doc => ({role: doc.data().role, text: String(doc.data().text || '')})), message);
  const model = MODEL(), schema = {type: 'object', additionalProperties: false, required: ['on_topic', 'reply'], properties: {on_topic: {type: 'boolean'}, reply: {type: 'string'}}};
  // Metered against the class teacher's AI usage, like every other classroom AI feature.
  return runMeteredAi(scope.ownerUid, 'reading-berry', model, hash('reading-berry-v1', scope.classId, scope.studentId, turnId), async observe => {
    const signal = AbortSignal.timeout(40_000);
    try {
      const response = await fetch('https://api.openai.com/v1/responses', {method: 'POST', headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json'}, signal, cache: 'no-store',
        body: JSON.stringify({model, store: false, max_output_tokens: 600, reasoning: {effort: 'none'}, instructions: BERRY_INSTRUCTIONS, text: {format: {type: 'json_schema', name: 'reading_berry', strict: true, schema}},
          input: [{role: 'user', content: [{type: 'input_text', text: JSON.stringify(prompt)}]}]})});
      if (!response.ok) {await response.body?.cancel(); throw providerFailure(response.status);}
      const payload = await readBoundedJson(response, 128 * 1024); observe(payload);
      return parseBerryOutput(completedAiText(payload));
    } catch (error) {
      if (signal.aborted) throw new AiError(504, '베리가 생각이 길어졌어. 다시 물어봐 줘.', 'AI_TIMEOUT');
      if (error instanceof ApiError) throw error;
      throw new AiError(503, '베리가 지금 대답하기 어려워. 잠시 뒤에 다시 물어봐 줘.', 'AI_UNAVAILABLE');
    }
  }, undefined, {trustedClassId: scope.classId});
}

export async function talkToBerry(scope: Scope, data: Record<string, unknown>) {
  const mode = BERRY_MODES.includes(data.mode as BerryMode) ? data.mode as BerryMode : 'ask';
  const raw = mode === 'ask' ? clean(data.text, '질문', LIMITS.berryText) : '';
  const message = maskPersonal(raw);
  const messages: BerryMessage[] = [];
  const finish = async (reply: string, flag: BerryMessage['flag'], left: number) => {messages.push(await save(scope, 'berry', reply, mode, flag)); return {messages, berryLeft: left};};

  if (mode === 'ask') {
    // Layer 3-4: the child's words are checked before anything else, and risk always reaches the teacher.
    const risk = safetyConcern(raw);
    if (risk) {
      messages.push(await save(scope, 'child', message, mode, 'safety'));
      await alertTeacher(scope, '도움이 필요할 수 있는 말', message);
      return finish(SAFETY_REPLY, 'safety', await useOne(scope).catch(() => 0));
    }
    const left = await useOne(scope);
    if (obviousOffTopic(raw)) {messages.push(await save(scope, 'child', message, mode, 'offtopic')); return finish(OFFTOPIC_REPLY, 'offtopic', left);}
    if (asksToWriteForThem(raw)) {messages.push(await save(scope, 'child', message, mode, null)); return finish(WRITE_FOR_ME_REPLY, null, left);}
    const checked = await moderate(message);
    if (checked === 'risk') {
      messages.push(await save(scope, 'child', message, mode, 'safety'));
      await alertTeacher(scope, '도움이 필요할 수 있는 말', message);
      return finish(SAFETY_REPLY, 'safety', left);
    }
    if (checked === 'blocked') {
      messages.push(await save(scope, 'child', message, mode, 'offtopic'));
      await alertTeacher(scope, '책과 맞지 않는 말', message);
      return finish(OFFTOPIC_REPLY, 'offtopic', left);
    }
    messages.push(await save(scope, 'child', message, mode, null));
    return answer(scope, mode, message, left, finish);
  }
  const left = await useOne(scope);
  return answer(scope, mode, '', left, finish);
}

async function answer(scope: Scope, mode: BerryMode, message: string, left: number, finish: (reply: string, flag: BerryMessage['flag'], left: number) => Promise<{messages: BerryMessage[]; berryLeft: number}>) {
  const result = await askModel(scope, mode, message, `${Date.now()}-${Math.random()}`);
  if (!result || !result.onTopic || !result.reply) return finish(OFFTOPIC_REPLY, 'offtopic', left);
  // Layer 5: the reply itself is checked before the child sees it.
  const reply = maskPersonal(result.reply);
  if (!acceptableReply(reply) || await moderate(reply) !== 'ok') return finish('음, 베리가 말을 잘 고르지 못했어. 다른 방법으로 물어봐 줄래? 이 책에서 제일 기억나는 장면은 뭐야?', null, left);
  await scope.bookRef.update({berryTalkAt: now(), berryTurns: FieldValue.increment(1)}).catch(() => undefined);
  return finish(reply, null, left);
}
