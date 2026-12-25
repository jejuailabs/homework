import 'server-only';
import {Timestamp, type Query} from 'firebase-admin/firestore';
import {db} from '@/lib/server/admin';
import {assertOrigin, getContext, type Context} from '@/lib/server/auth';
import {ApiError, isAdmin} from '@/lib/server/policy';
import {consumeModuleRate} from '@/modules/artwork-extensions/server-utils';
import {REPORT_RETENTION_DAYS, dueDate, isBerryClient, reportStatuses, validateDeletion, validateReport, type ReportStatus} from './policy';

/**
 * What the app stores ask for: reporting an AI answer, and deleting the account from inside the app.
 * Berry's own data goes at once. The ourclass account holds students' work, so a whole-account deletion is a request
 * the operator carries out; nothing here deletes a class, a student or a file.
 */
const requests = () => db().collection('accountDeletionRequests');
const reports = () => db().collection('berryReports');
type Input = Record<string, unknown>;

async function each(query: Query, run: (batch: FirebaseFirestore.WriteBatch, doc: FirebaseFirestore.QueryDocumentSnapshot) => void) {
  const docs = (await query.get()).docs;
  for (let i = 0; i < docs.length; i += 400) {const batch = db().batch(); docs.slice(i, i + 400).forEach(doc => run(batch, doc)); await batch.commit();}
}

/** Ends Berry's connection (every connected app when the whole account goes) and signs the phone app out everywhere. */
async function endAccess(uid: string, all: boolean, brainUrl: string) {
  const revokedAt = new Date().toISOString();
  const grants = (await db().collection('berryGrants').where('uid', '==', uid).get()).docs.filter(doc => !doc.data().revokedAt);
  const clientIds = [...new Set(grants.map(doc => String(doc.data().clientId)))];
  const clients = clientIds.length ? await db().getAll(...clientIds.map(id => db().doc(`berryClients/${id}`))) : [];
  const berry = new Set(clients.filter(doc => isBerryClient(doc.data()?.redirectUris ?? [], brainUrl)).map(doc => doc.id));
  const batch = db().batch();
  for (const doc of grants) if (all || berry.has(String(doc.data().clientId))) batch.update(doc.ref, {revokedAt, revokedReason: 'account_deletion'});
  await batch.commit();
  await each(db().collection('berryAppCodes').where('uid', '==', uid), (b, doc) => b.delete(doc.ref));
  await each(db().collection('berryAppSessions').where('uid', '==', uid), (b, doc) => b.delete(doc.ref));
}

export async function accountStatus(ctx: Context) {
  const data = (await requests().doc(ctx.uid).get()).data();
  return {email: ctx.email, request: data?.status === 'requested' ? {requestedAt: String(data.requestedAt), dueAt: String(data.dueAt)} : null};
}

/** eraseBrain must have finished before access ends: if it fails, the teacher is still signed in and can press again. */
export async function deleteAccount(ctx: Context, input: Input, surface: 'app' | 'web', brainUrl: string, eraseBrain: () => Promise<void>) {
  if (ctx.role === 'student') throw new ApiError(403, '학생 계정은 선생님께 말씀해 주세요.', 'FORBIDDEN');
  const scope = validateDeletion(input);
  if (!scope) throw new ApiError(400, '무엇을 지울지 골라 확인해 주세요.');
  await consumeModuleRate([{key: `account-delete:${ctx.uid}`, limit: 10, windowMs: 3_600_000}]);
  await eraseBrain();
  const now = Date.now(), at = new Date(now).toISOString();
  if (scope === 'all') await db().runTransaction(async tx => {
    const ref = requests().doc(ctx.uid), before = (await tx.get(ref)).data();
    // Asking twice keeps the first promise date.
    if (before?.status !== 'requested') tx.set(ref, {uid: ctx.uid, email: ctx.email, displayName: ctx.displayName, status: 'requested', surface, requestedAt: at, dueAt: dueDate(now), updatedAt: at});
  });
  await endAccess(ctx.uid, scope === 'all', brainUrl);
  await db().collection('adminAudit').doc().create({actorUid: ctx.uid, action: scope === 'all' ? 'account.delete.request' : 'berry.data.erase', target: ctx.uid, kind: 'change', outcome: 'success', createdAt: at, details: {surface}});
  return {ok: true, ...await accountStatus(ctx)};
}

export async function cancelDeletion(ctx: Context) {
  const ref = requests().doc(ctx.uid), at = new Date().toISOString();
  await db().runTransaction(async tx => {
    if ((await tx.get(ref)).data()?.status !== 'requested') throw new ApiError(409, '진행 중인 삭제 요청이 없어요.', 'NO_REQUEST');
    tx.update(ref, {status: 'cancelled', updatedAt: at});
  });
  return {ok: true, ...await accountStatus(ctx)};
}

export async function reportAnswer(ctx: Context, input: Input, surface: 'app' | 'web') {
  const value = validateReport(input);
  if (!value) throw new ApiError(400, '신고할 이유를 골라 주세요.');
  await consumeModuleRate([{key: `berry-report:${ctx.uid}`, limit: 20, windowMs: 3_600_000}]);
  const now = Date.now(), at = new Date(now).toISOString();
  await reports().doc().create({...value, uid: ctx.uid, email: ctx.email, surface, status: 'new', createdAt: at, updatedAt: at, expiresAt: Timestamp.fromMillis(now + REPORT_RETENTION_DAYS * 86_400_000)});
  return {ok: true};
}

async function adminList() {
  // Retention promise in the privacy policy: expired reports go whenever an operator opens the list.
  await each(reports().where('expiresAt', '<', Timestamp.now()).limit(200), (batch, doc) => batch.delete(doc.ref));
  const [reported, asked] = await Promise.all([reports().orderBy('createdAt', 'desc').limit(100).get(), requests().orderBy('requestedAt', 'desc').limit(100).get()]);
  const pick = (doc: FirebaseFirestore.DocumentSnapshot, keys: string[]) => ({id: doc.id, ...Object.fromEntries(keys.map(key => [key, doc.data()?.[key] ?? null]))});
  return {
    reports: reported.docs.map(doc => pick(doc, ['uid', 'email', 'reason', 'answer', 'question', 'note', 'surface', 'status', 'createdAt'])),
    requests: asked.docs.map(doc => pick(doc, ['uid', 'email', 'displayName', 'surface', 'status', 'requestedAt', 'dueAt'])),
  };
}

/** /api/berry/admin/*: the operator's list. Marking a request done only records it; the deletion itself is done by hand. */
export async function handleAccountAdmin(request: Request, segments: string[], read: () => Promise<Input>) {
  if (request.method !== 'GET') assertOrigin(request);
  const ctx = await getContext(request), [kind, id] = segments;
  if (!isAdmin(ctx.role)) throw new ApiError(403, '운영자만 볼 수 있어요.', 'FORBIDDEN');
  if (request.method === 'GET' && !kind) return adminList();
  if (request.method !== 'POST' || !id || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || !['reports', 'requests'].includes(kind)) throw new ApiError(404, '찾을 수 없어요.', 'NOT_FOUND');
  const {status} = await read(), at = new Date().toISOString();
  const allowed = kind === 'reports' ? (reportStatuses as readonly unknown[]).includes(status) : status === 'requested' || status === 'done';
  if (!allowed) throw new ApiError(400, '처리 상태를 확인해 주세요.');
  const ref = (kind === 'reports' ? reports() : requests()).doc(id);
  await db().runTransaction(async tx => {
    const before = (await tx.get(ref)).data();
    if (!before) throw new ApiError(404, '항목을 찾을 수 없어요.', 'NOT_FOUND');
    // A request the teacher took back must never be put back in line by the operator.
    if (before.status === 'cancelled') throw new ApiError(409, '선생님이 취소한 요청이에요.', 'CANCELLED');
    tx.update(ref, {status: status as ReportStatus | 'requested', updatedAt: at, updatedBy: ctx.uid});
    tx.create(db().collection('adminAudit').doc(), {actorUid: ctx.uid, action: `berry.${kind}.update`, target: id, kind: 'change', outcome: 'success', createdAt: at, details: {after: {status}}});
  });
  return {ok: true};
}
