import {openSheet, type Job, type Ready} from './open';

let worker: Worker | null = null, tickets = 0;
const waits = new Map<number, {done: (made: Ready) => void; fail: (why: Error) => void}>();

/** 일꾼에게 맡긴다. 일꾼이 그림을 그릴 수 없는 오래된 브라우저에서는 여기서 한다. 주소는 이 화면 기준으로 풀어서 넘긴다. */
export function ask(job: Job): Promise<Ready> {
  const given = {...job, backup: new URL(job.backup, location.href).href};
  if (typeof OffscreenCanvas === 'undefined' || !new OffscreenCanvas(1, 1).getContext('2d')) return openSheet(given);
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url));
    worker.onmessage = ({data: {ticket, made, error}}: MessageEvent<{ticket: number; made?: Ready; error?: string}>) => {
      const wait = waits.get(ticket); waits.delete(ticket);
      if (made) wait?.done(made); else wait?.fail(new Error(error ?? 'worker'));
    };
    worker.onerror = () => {waits.forEach(wait => wait.fail(new Error('worker'))); waits.clear(); worker?.terminate(); worker = null;};
  }
  const ticket = tickets += 1;
  return new Promise((done, fail) => {waits.set(ticket, {done, fail}); worker!.postMessage({ticket, job: given});});
}
