'use client';
import {extensionOf, isCancelCode, normalizeCode, type FailureReport} from './policy';

/** How the page is being shown: a home-screen app window and in-app browsers behave differently with sign-in. */
export function displayMode(): FailureReport['displayMode'] {
  if (typeof window === 'undefined') return undefined;
  if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent)) return 'in-app';
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?: boolean}).standalone === true;
  return standalone ? 'standalone' : 'browser';
}

/** File facts only: type, extension and size. The name and content never leave the device. */
export const fileFacts = (file?: Blob & {name?: string}) => file ? {contentType: file.type || undefined, extension: file.name ? extensionOf(file.name) : undefined, size: file.size} : {};

const recent = new Map<string, number>();
/**
 * Fire-and-forget: sends the failure in the background. It never throws and never waits, so the student's own error
 * message always shows exactly as before, whether or not the log is saved.
 */
export function reportFailure(report: FailureReport) {
  try {
    const code = normalizeCode(report.code);
    const full: FailureReport = {...report, code, cancelled: report.cancelled ?? isCancelCode(code), displayMode: report.displayMode ?? displayMode()};
    // The same failure repeated within a few seconds (a double tap) is one entry.
    const key = `${full.flow}|${full.stage}|${full.code}|${full.assignmentId ?? ''}|${full.size ?? ''}`, now = Date.now();
    if ((recent.get(key) ?? 0) > now - 5000) return;
    recent.set(key, now);
    void fetch('/api/failure-log', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(full), keepalive: true, credentials: 'same-origin'}).catch(() => {});
  } catch {/* logging must never break the page */}
}
