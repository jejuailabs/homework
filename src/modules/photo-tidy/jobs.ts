import 'server-only';
import {db} from '@/lib/server/admin';
import {TIDYING_MS} from './policy';
import {forgetArtwork, tidyArtwork} from './server';
import {syncSubmission} from '@/lib/server/homework-sync';
import {forgetSubmission, tidySubmission} from './homework';

/**
 * 올릴 때 저절로 다듬기. The upload is finished and answered first; the photo is tidied right after the answer, and the
 * shown picture changes then. A note in `photoTidyJobs` is written together with the upload itself, so a photo whose turn
 * was cut off (a restart, a dropped connection) is picked up again: at once, by the next upload on this server, when the
 * teacher opens the room or homework it belongs to, or by the nightly run.
 */
type Job = {kind: 'artwork'; exhibitionId: string; artworkId: string; uploadId: string} | {kind: 'homework'; submissionId: string};
type Data = FirebaseFirestore.DocumentData;
const LEASE_MS = 5 * 60_000, TRIES = 3, AT_ONCE = 2, RETRY_MS = 2000, SWEEP_EVERY_MS = 60_000, QUIET_MS = 4000, WAIT_MS = 90_000;
const jobs = () => db().collection('photoTidyJobs');
const now = () => new Date().toISOString(), pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Inside the transaction that saves the upload. The returned id goes to runTidyJob after the answer. */
export function queueTidy(tx: FirebaseFirestore.Transaction, id: string, job: Job) {
  tx.set(jobs().doc(id), {...job, createdAt: now(), tries: 0, leaseUntil: ''});
  return id;
}
/** Takes the job for a while, so two servers never tidy the same photo. The last try is followed by giving up. */
async function claim(id: string) {
  const ref = jobs().doc(id);
  return db().runTransaction(async tx => {
    const job = (await tx.get(ref)).data();
    if (!job || job.leaseUntil > now()) return null;
    if (job.tries < TRIES) tx.update(ref, {tries: job.tries + 1, leaseUntil: new Date(Date.now() + LEASE_MS).toISOString()});
    return job as Data;
  });
}
async function work(id: string) {
  const job = await claim(id);
  if (!job) return false;
  const artwork = job.kind === 'artwork', ref = jobs().doc(id);
  try {
    if (job.tries >= TRIES) await (artwork ? forgetArtwork(job.exhibitionId, job.artworkId, job.uploadId) : forgetSubmission(job.submissionId));
    else await (artwork ? tidyArtwork(job.exhibitionId, job.artworkId, job.uploadId) : tidySubmission(job.submissionId));
  } catch (error) {await ref.update({leaseUntil: ''}).catch(() => {/* The lease runs out by itself. */}); throw error;}
  await ref.delete();
  return true;
}

let busy = 0; const line: (() => void)[] = [];
/** A few photos at a time on one server: a whole class may send at the same moment. */
async function inLine<T>(run: () => Promise<T>) {
  if (busy >= AT_ONCE) await new Promise<void>(resolve => line.push(resolve)); else busy++;
  try {return await run();} finally {const next = line.shift(); if (next) next(); else busy--;}
}
let uploadAt = 0;
/** A room photo is being taken in on this server. Uploads come first: both need the processor, and somebody is waiting for this one. */
export const uploadSeen = () => {uploadAt = Date.now();};
async function untilQuiet() {for (const start = Date.now(); Date.now() - uploadAt < QUIET_MS && Date.now() - start < WAIT_MS;) await pause(500);}
let swept = 0;
/** After the answer. Never throws: what failed stays noted and is tried again later. */
export async function runTidyJob(id: string) {
  await untilQuiet();
  const attempt = () => inLine(() => work(id));
  // One quick retry absorbs a dropped storage connection.
  await attempt().catch(async () => {await pause(RETRY_MS); return attempt();}).catch(error => console.error('[photo-tidy] deferred', (error as Error)?.message ?? 'unknown'));
}
/** A few photos whose turn was cut off, at most once a minute on one server. Never throws. */
export async function catchUp() {
  if (Date.now() - swept < SWEEP_EVERY_MS) return;
  swept = Date.now(); await sweepTidyJobs(3).catch(() => console.error('[photo-tidy] sweep deferred'));
}
/** Photos whose turn was cut off. `budget` keeps the nightly run inside its own time. */
export async function sweepTidyJobs(limit = 40, budget = 45_000) {
  const start = Date.now(), before = new Date(start - TIDYING_MS).toISOString(); let done = 0, failed = 0;
  for (const doc of (await jobs().where('createdAt', '<', before).orderBy('createdAt').limit(limit).get()).docs) {
    if (Date.now() - start > budget) break;
    const job = doc.data();
    try {
      if (!await inLine(() => work(doc.id))) continue;
      done++;
      // The linked rooms were filled with the untidied photo long ago; they follow only where something changed.
      const sent = job.kind === 'homework' ? (await db().doc(`submissions/${job.submissionId}`).get()).data() : null;
      if (sent) await syncSubmission(sent.assignmentId, sent.studentId);
    } catch {failed++;}
  }
  return {done, failed};
}
