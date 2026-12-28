import 'server-only';
import {NextResponse, after} from 'next/server';
import {assertOrigin, getContext} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/policy';
import {access} from '@/modules/berry-connector/oauth';
import {connectorAllowed} from '@/modules/berry-connector/policy';
import {tryDemoUid} from '@/modules/try-live/server-config';
import {appContext, endAppSession, issueAppCode, redeemAppCode} from './app-session';
import {menuFlags} from '@/modules/berry-connector/classroom-tools';
import {notebookAvailableFor} from '@/modules/teacher-notebook/server';
import {recordBerryTurn} from '@/lib/server/ai';
import {HISTORY_LIMIT, HISTORY_MESSAGES, pastConversations, pastTurns, todayConversation} from './history';
import {BERRY_DEFAULT_MODEL, meterBerryStream, type BerryTurnResult} from './usage-meter';
import {attachmentTexts, attachmentsAvailable, rememberSent} from '@/modules/attachments/server';
import {accountStatus, cancelDeletion, deleteAccount, handleAccountAdmin, reportAnswer} from '@/modules/berry-account/server';
import {BERRY_ATTACHMENT_NOTE, BERRY_INLINE_CHARS, TOO_LONG_WITH_FILES, berryMessage, inlineForBerry} from '@/modules/attachments/policy';

/**
 * Same-origin proxy from the teacher's browser to the Berry brain. The session cookie stays on ourclass; the brain sees
 * only the service token and the teacher's uid (BERRY_IMPLEMENTATION_HANDOFF.md §3.5). The brain URL and token are server env.
 * The Berry phone app uses the same routes with an app token (app-session.ts) instead of the cookie.
 */
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const ID = /^[0-9a-f-]{36}$/;
const brain = () => ({url: process.env.BERRY_BRAIN_URL?.trim().replace(/\/+$/, '') ?? '', token: process.env.BERRY_SERVICE_TOKEN?.trim() ?? ''});

async function teacher(request: Request) {
  const app = await appContext(request), ctx = app ?? await getContext(request);
  const {url, token} = brain();
  const available = ctx.role !== 'student' && !!url && !!token && connectorAllowed(await access(), ctx.uid, ctx.role, process.env.BERRY_CONNECTOR_DISABLED, process.env.BERRY_CONNECTOR_MODE);
  return {ctx, available, bearer: !!app};
}
function call(uid: string, path: string, init: {method?: string; body?: unknown; timeout?: number} = {}) {
  const {url, token} = brain();
  return fetch(`${url}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), cache: 'no-store', signal: AbortSignal.timeout(init.timeout ?? 20_000),
    headers: {'X-Berry-Service-Token': token, 'X-Berry-Uid': uid, ...(init.body === undefined ? {} : {'Content-Type': 'application/json'})},
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
/** Brain answers pass through with their status; network failures become a plain 502. */
async function relay(response: Promise<Response>) {
  try {
    const res = await response, data = await res.json().catch(() => ({}));
    return json(res.ok ? data : {error: (data as {message?: string}).message ?? '베리가 답하지 못했어요.', code: (data as {error?: string}).error ?? 'BERRY_ERROR'}, res.ok ? 200 : res.status);
  } catch {return json({error: '베리에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'BERRY_UNREACHABLE'}, 502);}
}
/** One stored conversation as the panel shows it. The brain answers only for this teacher's own conversations. */
async function storedTurns(uid: string, id: string) {
  const res = await call(uid, `/conversations/${id}/messages?limit=${HISTORY_MESSAGES}`);
  if (!res.ok) throw new ApiError(res.status === 404 ? 404 : 502, res.status === 404 ? '대화를 찾을 수 없어요.' : '대화를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', 'BERRY_HISTORY');
  return pastTurns((await res.json() as {messages?: unknown}).messages);
}
/** today: the conversation to go on with; past: the list; an id: one conversation. */
async function history(uid: string, which: string | undefined) {
  // The tour's demo teacher is shared by every visitor: nobody may read what another one said.
  if (uid === tryDemoUid()) return {conversation_id: null, messages: [], conversations: []};
  try {
    if (which && ID.test(which)) return {conversation_id: which, messages: await storedTurns(uid, which)};
    const res = await call(uid, which === 'today' ? '/conversations' : `/conversations/index?limit=${HISTORY_LIMIT}`);
    if (!res.ok) throw new Error('history');
    const rows = (await res.json() as {conversations?: unknown}).conversations;
    if (which !== 'today') return {conversations: pastConversations(rows)};
    const id = todayConversation(rows, Date.now());
    return {conversation_id: id, messages: id ? await storedTurns(uid, id) : []};
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, '대화를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', 'BERRY_UNREACHABLE');
  }
}
async function input(request: Request) {
  const raw = await request.text();
  if (raw.length > 20_000) throw new ApiError(413, '입력이 너무 커요.');
  try {const data = JSON.parse(raw || '{}'); if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}

export async function handleBerry(request: Request, segments: string[]) {
  try {
    const method = request.method, [head, id, action] = segments;
    // The app exchanges its one-time code before it has any session.
    if (head === 'app' && id === 'token' && method === 'POST') {const data = await input(request); return json(await redeemAppCode(data.code, data.verifier));}
    if (head === 'admin') return json(await handleAccountAdmin(request, segments.slice(1), () => input(request)));
    const {ctx, available, bearer} = await teacher(request);
    // Cookie requests come from browsers and keep the same-origin check; a valid app token carries no cookie to forge.
    if (method !== 'GET' && !bearer) assertOrigin(request);
    const surface = bearer ? 'app' : 'web';
    if (head === 'status' && method === 'GET') {
      const name = bearer ? ctx.displayName : undefined;
      if (!available) return json({available: false, connected: false, name});
      try {
        const res = await call(ctx.uid, '/connections/ourclass');
        // Scopes let the panel lock what this connection cannot do and offer a reconnect; older grants never widen on refresh.
        const data = res.ok ? await res.json() as {connected?: unknown; scopes?: unknown} : null;
        const flags = menuFlags(), notebook = await notebookAvailableFor(ctx.uid, ctx.role).catch(() => false);
        const off = [!flags.cards && 'cards', !notebook && 'notebook', !flags.playground && 'playground'].filter(Boolean);
        return json({available: true, connected: !!data?.connected, scopes: Array.isArray(data?.scopes) ? data.scopes : undefined, off, name, attach: attachmentsAvailable()});
      } catch {return json({available: true, connected: false, unreachable: true, name});}
    }
    if (head === 'app' && id === 'logout' && method === 'POST' && bearer) {await endAppSession(request); return json({ok: true});}
    // Deleting works even where Berry is switched off for this teacher: the data may be from before.
    if (head === 'account' && ctx.role !== 'student') {
      if (method === 'GET' && !id) return json(await accountStatus(ctx));
      if (method === 'POST' && id === 'cancel') return json(await cancelDeletion(ctx));
      if (method === 'POST' && id === 'delete') return json(await deleteAccount(ctx, await input(request), surface, brain().url, async () => {
        if (!brain().url || !brain().token) throw new ApiError(503, '지금은 지울 수 없어요. 잠시 후 다시 시도해 주세요.', 'BERRY_UNREACHABLE');
        const res = await call(ctx.uid, '/account', {method: 'DELETE', timeout: 30_000}).catch(() => null);
        if (!res?.ok) throw new ApiError(502, ((await res?.json().catch(() => null)) as {message?: string} | null)?.message ?? '베리 기록을 지우지 못했어요. 잠시 후 다시 시도해 주세요.', 'BERRY_ERASE_FAILED');
      }));
    }
    if (!available) return json({error: '베리를 아직 사용할 수 없어요.', code: 'BERRY_UNAVAILABLE'}, 403);
    // Only a browser session can approve a phone sign-in.
    if (head === 'app' && id === 'code' && method === 'POST' && !bearer) {const data = await input(request); return json({code: await issueAppCode(ctx.uid, data.challenge)});}
    if (head === 'connect' && method === 'POST') return relay(call(ctx.uid, '/connections/ourclass/start', {body: {surface}}));
    if (head === 'chat' && method === 'POST') {
      const data = await input(request), typed = typeof data.text === 'string' ? data.text.trim() : '';
      // Attached files were already read into text (modules/attachments); Berry gets that text, never the file.
      const attached = Array.isArray(data.attachments) && data.attachments.length && attachmentsAvailable() ? await attachmentTexts(ctx.uid, data.attachments) : [];
      if ((!typed && !attached.length) || typed.length > 4000) throw new ApiError(400, '메시지를 확인해 주세요.');
      // The marker stays in the conversation so a later turn can still name the file and read it again.
      const text = berryMessage(typed, attached);
      if (text === null) throw new ApiError(400, TOO_LONG_WITH_FILES, 'TEXT_TOO_LONG');
      // "이 사진들" in this turn or a later one means these files; hanging photos looks them up here.
      if (attached.length) await rememberSent(ctx.uid, attached.map(file => file.id)).catch(() => {});
      const given = (data.context ?? {}) as {route?: unknown; greeting?: unknown};
      const route = typeof given.route === 'string' ? given.route.slice(0, 200) : undefined;
      // The panel's first hello of the day, so Berry can pick up a reply to it; a short written line, never teacher data.
      const greeting = typeof given.greeting === 'string' ? given.greeting.slice(0, 300) : undefined;
      // The brain refuses request bodies over 20,000 characters, and tabs and line breaks double when encoded:
      // shrink the inline share until the whole request fits. Berry reads the rest with read_attachment.
      const withFiles = (budget: number) => ({...(route ? {route} : {}), ...(greeting ? {greeting} : {}), attachments: inlineForBerry(attached, budget), attachments_note: BERRY_ATTACHMENT_NOTE});
      const fitted = attached.length ? [BERRY_INLINE_CHARS, 5000, 3000, 1500, 400].map(withFiles).find(value => JSON.stringify({text, context: value}).length < 18_500) ?? withFiles(0) : null;
      const context = fitted ?? (route || greeting ? {...(route ? {route} : {}), ...(greeting ? {greeting} : {})} : undefined);
      const startedAt = Date.now();
      const res = await call(ctx.uid, '/chat', {body: {text, surface, conversation_id: typeof data.conversation_id === 'string' && ID.test(data.conversation_id) ? data.conversation_id : undefined, context}, timeout: 58_000})
        .catch(() => null);
      if (!res) return json({error: '베리에 연결하지 못했어요.', code: 'BERRY_UNREACHABLE'}, 502);
      if (!res.ok || !res.body) return relay(Promise.resolve(res));
      // Server-sent events stream straight through; only the closing usage counts are read, for the admin API usage report.
      let ended!: (result: BerryTurnResult) => void;
      const turn = new Promise<BerryTurnResult>(resolve => {ended = resolve;});
      // A stream that never closes still gets a (failed) record once the route's time is up.
      const limit = setTimeout(() => ended({ok: false, model: BERRY_DEFAULT_MODEL, providerUsage: {}, toolCalls: 0}), 59_000);
      after(() => turn.then(result => {clearTimeout(limit); return recordBerryTurn(ctx.uid, {...result, surface}, startedAt);}).catch(() => console.error('Berry usage record failed')));
      return new Response(meterBerryStream(res.body, ended), {headers: {'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'}});
    }
    // Phone notifications belong to the app: only a call with its token can add or remove a phone.
    if (head === 'push' && method === 'POST' && ['register', 'unregister'].includes(id ?? '')) {
      if (!bearer) return json({error: '베리 앱에서만 켤 수 있어요.', code: 'APP_ONLY'}, 403);
      const data = await input(request);
      return relay(call(ctx.uid, `/push/${id}`, {body: {token: data.token, platform: data.platform}}));
    }
    // Briefing time and notification switches; the brain accepts known fields with valid values only.
    if (head === 'settings' && method === 'GET') return relay(call(ctx.uid, '/settings'));
    if (head === 'settings' && method === 'POST') {const data = await input(request); return relay(call(ctx.uid, '/settings', {body: {briefing_time: data.briefing_time, briefing_push: data.briefing_push, briefing_weekend: data.briefing_weekend}}));}
    // Today's briefing: made by the brain at the teacher's time when their phone gets notifications, otherwise on the first open of the day.
    if (head === 'briefing' && method === 'GET') return relay(call(ctx.uid, '/briefing/today', {timeout: 30_000}));
    // The phone app asks for this before the first chat; the brain keeps the answer and its version.
    if (head === 'consent' && method === 'GET') return relay(call(ctx.uid, '/consent'));
    if (head === 'consent' && method === 'POST') {const data = await input(request); return relay(call(ctx.uid, '/consent', {body: {agree: data.agree, version: data.version}}));}
    if (head === 'report' && method === 'POST') return json(await reportAnswer(ctx, await input(request), surface));
    if (head === 'inbox' && method === 'GET' && !id) {
      const status = new URL(request.url).searchParams.get('status') ?? 'open';
      if (!['open', 'approved', 'rejected', 'done'].includes(status)) throw new ApiError(400, '상태를 확인해 주세요.');
      return relay(call(ctx.uid, `/inbox?status=${status}`));
    }
    if (head === 'inbox' && method === 'POST' && id && ID.test(id) && ['approve', 'reject', 'done'].includes(action ?? '')) return relay(call(ctx.uid, `/inbox/${id}/${action}`, {body: {}, timeout: 30_000}));
    if (head === 'conversations' && method === 'GET' && (id === 'today' || id === 'past' || id && ID.test(id))) return json(await history(ctx.uid, id));
    if (head === 'conversations' && method === 'GET' && !id) return relay(call(ctx.uid, '/conversations'));
    if (head === 'reminders' && method === 'GET') return relay(call(ctx.uid, '/reminders'));
    if (head === 'memories' && method === 'GET' && !id) return relay(call(ctx.uid, '/memories'));
    if (head === 'memories' && method === 'POST' && id && ID.test(id) && action === 'forget') return relay(call(ctx.uid, `/memories/${id}`, {method: 'DELETE'}));
    return json({error: '찾을 수 없어요.', code: 'NOT_FOUND'}, 404);
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    console.error('Berry proxy failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '처리하지 못했어요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
