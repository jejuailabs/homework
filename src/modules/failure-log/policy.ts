/**
 * Failure log: why a student's (or teacher's) sign-in or homework upload did not finish, and why a teacher's homework
 * check screen (class list, homework list, submission status) did not open.
 * Pure rules shared by the browser, the server and the tests. Never holds file content, file names or login codes.
 */
export const FAILURE_RETENTION_DAYS = 30;
export const failureFlows = ['login', 'upload', 'teacher'] as const;
export const failureStages = ['code', 'auth', 'session', 'prepare', 'reserve', 'transfer', 'submit', 'classes', 'list', 'detail'] as const;
export const failureStores = ['r2', 'firebase', 'r2-fallback'] as const;
export type FailureFlow = typeof failureFlows[number];
export type FailureStage = typeof failureStages[number];
export type FailureStore = typeof failureStores[number];

export const stageLabels: Record<FailureStage, string> = {
  code: '로그인 · 코드 확인', auth: '로그인 · 계정 연결', session: '로그인 · 세션 저장',
  prepare: '업로드 1 · 파일 준비', reserve: '업로드 2 · 업로드 예약', transfer: '업로드 3 · 파일 전송', submit: '업로드 4 · 제출 저장',
  classes: '숙제 검사 · 학급 목록', list: '숙제 검사 · 과제 목록', detail: '숙제 검사 · 제출 현황',
};
/** Which steps belong to which flow; a report mixing them is dropped. */
export const flowStages: Record<FailureFlow, readonly FailureStage[]> = {
  login: ['code', 'auth', 'session'], upload: ['prepare', 'reserve', 'transfer', 'submit'], teacher: ['classes', 'list', 'detail'],
};
export const flowLabels: Record<FailureFlow, string> = {login: '로그인', upload: '숙제 올리기', teacher: '숙제 검사'};
export const storeLabels: Record<FailureStore, string> = {r2: 'R2', firebase: '파이어베이스', 'r2-fallback': 'R2→파이어베이스 우회'};

/** What the browser sends. Every field is optional except flow/stage/code; the server fills who it was from the session. */
export type FailureReport = {
  flow: FailureFlow; stage: FailureStage; code: string; message?: string; cancelled?: boolean; role?: string;
  assignmentId?: string; store?: FailureStore; fallback?: 'used' | 'failed'; httpStatus?: number;
  contentType?: string; extension?: string; size?: number; compress?: string; fileCount?: number; displayMode?: string;
};

const text = (value: unknown, max: number, pattern = /^[\w.:/+\- ]*$/) => typeof value === 'string' && value.length && value.length <= max && pattern.test(value) ? value : undefined;
const count = (value: unknown, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : undefined;
const oneOf = <T extends string>(list: readonly T[], value: unknown) => (list as readonly unknown[]).includes(value) ? value as T : undefined;

/** Accepts only known shapes; anything odd is dropped rather than stored. Returns null when the report is unusable. */
export function cleanReport(raw: unknown): FailureReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const flow = oneOf(failureFlows, value.flow), stage = oneOf(failureStages, value.stage), code = text(value.code, 64, /^[\w.:/\-]+$/);
  if (!flow || !stage || !code) return null;
  if (!flowStages[flow].includes(stage)) return null;
  const report: FailureReport = {flow, stage, code};
  // Free text is trimmed to one line; it is our own error message, never user input.
  const message = typeof value.message === 'string' ? value.message.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (message) report.message = message;
  if (value.cancelled === true) report.cancelled = true;
  const role = oneOf(['student', 'teacher', 'parent'] as const, value.role); if (role) report.role = role;
  const assignmentId = text(value.assignmentId, 128, /^[\w-]+$/); if (assignmentId) report.assignmentId = assignmentId;
  const store = oneOf(failureStores, value.store); if (store) report.store = store;
  const fallback = oneOf(['used', 'failed'] as const, value.fallback); if (fallback) report.fallback = fallback;
  const httpStatus = count(value.httpStatus, 599); if (httpStatus) report.httpStatus = httpStatus;
  const contentType = text(value.contentType, 100, /^[\w.+\-]+\/[\w.+\-]+$/); if (contentType) report.contentType = contentType.toLowerCase();
  const extension = text(value.extension, 12, /^[a-z0-9]+$/i); if (extension) report.extension = extension.toLowerCase();
  const size = count(value.size, 50 * 1024 ** 3); if (size !== undefined) report.size = size;
  const compress = oneOf(['compressed', 'small', 'unsupported', 'too-large', 'not-smaller', 'failed', 'timeout', 'error'] as const, value.compress); if (compress) report.compress = compress;
  const fileCount = count(value.fileCount, 100); if (fileCount !== undefined) report.fileCount = fileCount;
  const displayMode = oneOf(['browser', 'standalone', 'in-app'] as const, value.displayMode); if (displayMode) report.displayMode = displayMode;
  return report;
}

/** Browser errors arrive as sentences ("Failed to fetch", "Load failed"): turn them into a code the server accepts. */
export const normalizeCode = (code: string) => code.trim().replace(/[^\w.:/\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'UNKNOWN';

/** "file.HEIC" → "heic". Only the extension leaves the device, never the name. */
export function extensionOf(name: string) {
  const match = /\.([a-z0-9]{1,10})$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : undefined;
}

/** A short, human label for the device so an operator can group failures (아이폰 사파리, 삼성 인터넷 …). */
export function deviceLabel(userAgent: string) {
  const ua = userAgent || '';
  if (!ua.trim()) return '알 수 없음';
  const os = /iPhone|iPod/.test(ua) ? '아이폰' : /iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua)) ? '아이패드' : /Android/.test(ua) ? '안드로이드' : /Windows/.test(ua) ? '윈도우' : /CrOS/.test(ua) ? '크롬북' : /Macintosh/.test(ua) ? '맥' : '기타';
  const browser = /KAKAOTALK/i.test(ua) ? '카카오톡 앱' : /NAVER\(inapp|NAVER/.test(ua) && /inapp/i.test(ua) ? '네이버 앱' : /Instagram|FBAN|FBAV|Line\//.test(ua) ? '기타 앱 내부' : /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /Whale/.test(ua) ? '웨일' : /EdgA?\//.test(ua) ? '엣지' : /CriOS/.test(ua) ? '크롬' : /FxiOS|Firefox/.test(ua) ? '파이어폭스' : /Chrome\//.test(ua) ? '크롬' : /Safari\//.test(ua) ? '사파리' : '기타 브라우저';
  return `${os} ${browser}`;
}

/** Codes that mean the person stopped it themselves; kept apart from real failures. */
export const isCancelCode = (code: string) => ['UPLOAD_CANCELLED', 'AbortError', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(code);

/** Admin list filters: unknown values are ignored. */
export type FailureFilter = {from?: string; to?: string; code?: string; store?: FailureStore; flow?: FailureFlow; stage?: FailureStage; includeCancelled?: boolean};
export function cleanFilter(params: URLSearchParams): FailureFilter {
  const day = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
  const filter: FailureFilter = {};
  const from = day(params.get('from')), to = day(params.get('to'));
  if (from) filter.from = from; if (to) filter.to = to;
  const code = text(params.get('code'), 64, /^[\w.:/\-]+$/); if (code) filter.code = code;
  const store = oneOf(failureStores, params.get('store')); if (store) filter.store = store;
  const flow = oneOf(failureFlows, params.get('flow')); if (flow) filter.flow = flow;
  const stage = oneOf(failureStages, params.get('stage')); if (stage) filter.stage = stage;
  if (params.get('cancelled') === '1') filter.includeCancelled = true;
  return filter;
}

/** Korea-time day "2026-12-06" → the UTC instant it starts. */
export const kstDayStart = (day: string) => new Date(`${day}T00:00:00+09:00`).toISOString();
