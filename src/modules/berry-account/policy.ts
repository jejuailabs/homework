// Rules for account deletion and answer reports in the Berry app and on /account/delete. Pure functions, no server code.

/** Working promise shown to the teacher; the operator must finish a whole-account deletion within it. */
export const DELETION_DAYS = 10;
export const REPORT_RETENTION_DAYS = 365;
export const deletionScopes = ['berry', 'all'] as const;
/** berry = what Berry keeps, erased at once. all = that, plus a request for the operator to delete the ourclass account. */
export type DeletionScope = typeof deletionScopes[number];

export const reportReasons = ['wrong', 'harmful', 'privacy', 'other'] as const;
export type ReportReason = typeof reportReasons[number];
export const reportReasonLabels: Record<ReportReason, string> = {
  wrong: '사실과 달라요', harmful: '불쾌하거나 위험한 내용이에요', privacy: '개인정보가 드러나요', other: '그 밖의 문제예요',
};
export const reportStatuses = ['new', 'done'] as const;
export type ReportStatus = typeof reportStatuses[number];
export type RequestStatus = 'requested' | 'cancelled' | 'done';
export const reportLimits = {answer: 4000, question: 1000, note: 500};

const clean = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '';

export type ReportInput = {reason: ReportReason; answer: string; question: string; note: string};
/** Long text is cut, not refused: a report must not fail because the answer it is about was long. */
export function validateReport(input: Record<string, unknown>): ReportInput | null {
  if (!(reportReasons as readonly unknown[]).includes(input.reason)) return null;
  const answer = clean(input.answer, reportLimits.answer);
  return answer ? {reason: input.reason as ReportReason, answer, question: clean(input.question, reportLimits.question), note: clean(input.note, reportLimits.note)} : null;
}

/** Only an explicit confirmation counts, so a stray or half-built call never erases anything. */
export function validateDeletion(input: Record<string, unknown>): DeletionScope | null {
  return input.confirm === true && (deletionScopes as readonly unknown[]).includes(input.scope) ? input.scope as DeletionScope : null;
}
export const dueDate = (now: number) => new Date(now + DELETION_DAYS * 86_400_000).toISOString();

/** Berry's own connection is told apart from other apps the teacher connected by where its sign-in returns: the brain. */
export function isBerryClient(redirectUris: readonly string[], brainUrl: string) {
  if (!brainUrl) return false;
  return redirectUris.some(uri => {try {return new URL(uri).origin === new URL(brainUrl).origin;} catch {return false;}});
}
