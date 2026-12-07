import 'server-only';
import {db} from '@/lib/server/admin';
import {getContext, type Context} from '@/lib/server/auth';
import {ApiError, isAdmin} from '@/lib/server/policy';
import {consumeModuleRate, digest, moduleOrigin} from '@/modules/artwork-extensions/server-utils';
import {pg, supabaseReady} from '@/modules/data-store/pg';
import {FAILURE_RETENTION_DAYS, cleanFilter, cleanReport, deviceLabel, isCancelCode, kstDayStart, type FailureReport} from './policy';

// Own table only: ourclass.failure_logs (Supabase, app role; Berry's role cannot read the ourclass schema).
const headers = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'};
const json = (value: unknown, status = 200) => Response.json(value, {status, headers});
const address = (request: Request) => (request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();

type Who = {role?: string; userUid?: string; studentId?: string; classId?: string};
type Row = FailureReport & Who & {source: 'client' | 'server'; device?: string; userAgent?: string; ipHash?: string; at?: string};

async function insert(row: Row) {
  if (!supabaseReady()) return false;
  await pg()`insert into ourclass.failure_logs ${pg()({
    ...(row.at ? {created_at: row.at} : {}), source: row.source, flow: row.flow, stage: row.stage, code: row.code, message: row.message ?? null,
    cancelled: row.cancelled ?? isCancelCode(row.code), role: row.role ?? null, user_uid: row.userUid ?? null,
    student_id: row.studentId ?? null, class_id: row.classId ?? null, assignment_id: row.assignmentId ?? null,
    store: row.store ?? null, fallback: row.fallback ?? null, http_status: row.httpStatus ?? null,
    content_type: row.contentType ?? null, extension: row.extension ?? null, size: row.size ?? null, compress: row.compress ?? null,
    file_count: row.fileCount ?? null, device: row.device ?? null, display_mode: row.displayMode ?? null,
    user_agent: row.userAgent ?? null, ip_hash: row.ipHash ?? null,
  })}`;
  return true;
}

/** From the browser. Who it was comes from the session (never from the report); a sign-in failure has no session. */
async function report(request: Request) {
  moduleOrigin(request);
  if (Number(request.headers.get('content-length')) > 4096) throw new ApiError(413, '기록이 너무 커요.');
  const body = cleanReport(await request.json().catch(() => null));
  if (!body) throw new ApiError(400, '기록 형식을 확인해 주세요.');
  let ctx: Context | null = null, sessionCode = '';
  try {ctx = await getContext(request);} catch (error) {sessionCode = error instanceof ApiError ? error.code || String(error.status) : 'SESSION_CHECK_FAILED';}
  const ip = address(request), ipHash = digest(`failure-log:${ip}`).slice(0, 16);
  await consumeModuleRate([{key: `failure-log-ip:${ip}`, limit: 300, windowMs: 3_600_000}, ...(ctx ? [{key: `failure-log-uid:${ctx.uid}`, limit: 120, windowMs: 3_600_000}] : [])]);
  const userAgent = (request.headers.get('user-agent') ?? '').slice(0, 400);
  // An upload failing because the sign-in ran out shows up here as the session code, next to the browser's own code.
  const message = sessionCode && body.flow === 'upload' ? `${body.message ? body.message + ' · ' : ''}세션 확인: ${sessionCode}` : body.message;
  const saved = await insert({
    ...body, message, source: 'client', device: deviceLabel(userAgent), userAgent, ipHash,
    role: ctx?.role ?? body.role, userUid: ctx?.uid, studentId: ctx?.studentId, classId: ctx?.classId,
  });
  return {ok: saved};
}

/** Server-side failures nobody reported from a browser (for example, an upload the page never finished). Never throws. */
export async function logServerFailure(row: FailureReport & Who & {at?: string}) {
  try {
    const clean = cleanReport(row), at = row.at && !Number.isNaN(Date.parse(row.at)) ? new Date(row.at).toISOString() : undefined;
    if (clean) await insert({...clean, ...pickWho(row), source: 'server', ...(at ? {at} : {})});
  }
  catch (error) {console.error('failure log write skipped', (error as Error).message);}
}
const pickWho = (row: Who): Who => ({role: row.role, userUid: row.userUid, studentId: row.studentId, classId: row.classId});

/** Nightly: entries older than the retention window are removed. */
export async function cleanupFailureLogs() {
  if (!supabaseReady()) return {deleted: 0};
  const rows = await pg()`delete from ourclass.failure_logs where created_at < now() - make_interval(days => ${FAILURE_RETENTION_DAYS})`;
  return {deleted: rows.count};
}

async function adminList(request: Request) {
  if (!supabaseReady()) return {items: [], byCode: [], ready: false};
  const filter = cleanFilter(new URL(request.url).searchParams), sql = pg();
  const where = [
    sql`true`,
    ...(filter.from ? [sql`created_at >= ${kstDayStart(filter.from)}`] : [sql`created_at >= now() - interval '7 days'`]),
    ...(filter.to ? [sql`created_at < ${kstDayStart(filter.to)}::timestamptz + interval '1 day'`] : []),
    ...(filter.code ? [sql`code = ${filter.code}`] : []),
    ...(filter.store ? [sql`store = ${filter.store}`] : []),
    ...(filter.flow ? [sql`flow = ${filter.flow}`] : []),
    ...(filter.stage ? [sql`stage = ${filter.stage}`] : []),
    ...(filter.includeCancelled ? [] : [sql`not cancelled`]),
  ].reduce((all, part) => sql`${all} and ${part}`);
  const [items, byCode] = await Promise.all([
    sql`select id, created_at, source, flow, stage, code, message, cancelled, role, student_id, class_id, assignment_id, store, fallback, http_status,
          content_type, extension, size, compress, file_count, device, display_mode, user_agent
        from ourclass.failure_logs where ${where} order by created_at desc limit 300`,
    sql`select code, count(*)::int as count, count(distinct coalesce(student_id, user_uid, ip_hash))::int as people
        from ourclass.failure_logs where ${where} group by code order by count desc limit 30`,
  ]);
  // Names are looked up only for the rows shown, so the log itself never stores them.
  const pairs = [...new Set(items.filter(row => row.student_id && row.class_id).map(row => `${row.class_id}/${row.student_id}`))].slice(0, 200);
  const classIds = [...new Set(items.map(row => row.class_id).filter(Boolean) as string[])].slice(0, 100);
  const [students, classes] = await Promise.all([
    pairs.length ? db().getAll(...pairs.map(pair => db().doc(`classes/${pair.split('/')[0]}/students/${pair.split('/')[1]}`))) : [],
    classIds.length ? db().getAll(...classIds.map(id => db().doc(`classes/${id}`))) : [],
  ]);
  const studentNames = Object.fromEntries(students.map((doc, i) => [pairs[i], doc.exists ? `${doc.get('number') ?? ''}번 ${doc.get('name') ?? ''}`.trim() : '']));
  const classNames = Object.fromEntries(classes.map((doc, i) => [classIds[i], doc.exists ? String(doc.get('name') ?? '') : '']));
  return {items: items.map(row => ({...row, student_name: row.student_id && row.class_id ? studentNames[`${row.class_id}/${row.student_id}`] || '' : '', class_name: row.class_id ? classNames[row.class_id as string] || '' : ''})), byCode, ready: true, filter};
}

export async function handleFailureLog(request: Request, segments: string[]) {
  try {
    const [first, ...rest] = segments;
    if (rest.length) throw new ApiError(404, '찾을 수 없어요.');
    if (first === 'admin') {
      if (request.method !== 'GET') throw new ApiError(405, '요청 방식을 확인해 주세요.');
      const ctx = await getContext(request);
      if (!isAdmin(ctx.role)) throw new ApiError(403, '운영자만 볼 수 있어요.');
      return json(await adminList(request));
    }
    if (first || request.method !== 'POST') throw new ApiError(405, '요청 방식을 확인해 주세요.');
    return json(await report(request));
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('failure log failed', (error as Error).message);
    return json({error: error instanceof ApiError ? error.message : '기록하지 못했어요.'}, error instanceof ApiError ? error.status : 500);
  }
}
