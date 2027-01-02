import {cargo, openSheet, type Job} from './open';

self.onmessage = async ({data: {ticket, job}}: MessageEvent<{ticket: number; job: Job}>) => {
  const back = self as unknown as Worker;
  try {const made = await openSheet(job); back.postMessage({ticket, made}, cargo(made));}
  catch (problem) {back.postMessage({ticket, error: String(problem)});}
};
