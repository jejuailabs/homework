import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {planPages, workCount} from './print.mjs';
import {BookError, fontFaces, finishCover, joinParts, launch, PAGES_PER_PART, renderCover, renderPart} from './render.mjs';

const now = () => new Date().toISOString(), LEASE = 5 * 60_000;
/** Stop before the 30 minute request limit; the queue calls again and the next run goes on from the last finished part. */
const RUN_BUDGET = 22 * 60_000;
export const bookFolder = job => `class-artbooks/books/${job.ownerUid}/${job.id}/`;
const FILES = {print: 'print-inner.pdf', cover: 'print-cover.pdf', ebook: 'ebook.pdf'};

/** Pictures are read with the short-lived links the web server signed into the snapshot, so this worker needs no key to the picture store. */
export async function loadPicture(work, request = fetch) {
  const url = new URL(work.src);
  if (url.protocol !== 'https:' || !/(^|\.)(storage\.googleapis\.com|r2\.cloudflarestorage\.com)$/.test(url.hostname)) throw Object.assign(Error('host'), {missing: true});
  const response = await request(url, {signal: AbortSignal.timeout(60_000)});
  if (response.status === 404) throw Object.assign(Error('missing'), {missing: true});
  if (!response.ok) throw Error('HTTP ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Makes one book. Nobody has to keep a screen open: progress is written to classBooks/{id} and read back by the teacher's page.
 * Finished parts are stored as they are made, so a restart, a new version or a time limit costs at most one part.
 */
export async function processBook({db, bucket, chrome, fontFolder, load = loadPicture, budget = RUN_BUDGET}, jobId, version) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) throw new BookError('BOOK_JOB_INVALID');
  const ref = db.doc('classBooks/' + jobId), token = randomUUID(), started = Date.now();
  const job = await db.runTransaction(async tx => {
    const value = (await tx.get(ref)).data();
    if (!value || value.version !== version || !['queued', 'working'].includes(value.status)) return null;
    if (value.status === 'working' && value.leaseUntil > Date.now()) return 'busy';
    const patch = {status: 'working', lease: token, leaseUntil: Date.now() + LEASE, startedAt: value.startedAt || now(), updatedAt: now(), attempts: (value.attempts || 0) + 1, error: ''};
    tx.update(ref, patch);
    return {...value, ...patch, id: jobId};
  });
  if (!job) return 'skipped';
  // A second delivery while the first still runs: ask the queue to come back in case the first one dies.
  if (job === 'busy') throw new BookError('BOOK_BUSY', true);
  const base = bookFolder(job), timings = {...(job.timings || {})};
  let temp, browser, heartbeat, made = [];
  // By name, not by folder: this worker's storage permission covers its own files but not listing the bucket.
  const clear = names => Promise.all(names.map(name => bucket.file(base + name).delete({ignoreNotFound: true}).catch(() => {})));
  const update = patch => db.runTransaction(async tx => {
    const value = (await tx.get(ref)).data();
    if (value?.lease !== token || value.version !== version || value.status !== 'working') throw new BookError('BOOK_SUPERSEDED');
    tx.update(ref, {...patch, updatedAt: now(), leaseUntil: Date.now() + LEASE});
  });
  const save = (path, name, type = 'application/pdf') => bucket.upload(path, {destination: base + name, resumable: false, metadata: {contentType: type, cacheControl: 'private,no-store'}});
  const timed = async (name, run) => {const at = Date.now(); try {return await run();} finally {timings[name] = (timings[name] || 0) + Date.now() - at;}};
  try {
    heartbeat = setInterval(() => void update({}).catch(() => {}), 60_000);
    const {book, formats} = JSON.parse((await bucket.file(base + 'snapshot.json').download())[0].toString('utf8'));
    const pages = planPages(book), parts = Math.ceil(pages.length / PAGES_PER_PART), fonts = fontFaces(fontFolder);
    made = formats.flatMap(f => Array.from({length: parts}, (_, n) => `parts/${f}-${n}.pdf`));
    temp = await mkdtemp(join(tmpdir(), 'class-book-'));
    // Joining the parts counts as one more step at the end.
    let {partsDone = 0, links = [], spine = 0} = job;
    await update({pages: pages.length, parts, works: workCount(book)});
    if (partsDone < parts) {
      browser = await launch(chrome);
      while (partsDone < parts) {
        if (Date.now() - started > budget) throw new BookError('BOOK_CONTINUE', true);
        const part = partsDone, result = await timed('pages', () => renderPart({browser, book, pages: pages.slice(part * PAGES_PER_PART, (part + 1) * PAGES_PER_PART), part, folder: temp, formats, fonts, load}));
        links = [...links, ...result.links];
        if (part === 0 && formats.includes('print')) {
          const cover = await timed('pages', () => renderCover({browser, book, pages: pages.length, folder: temp, pictures: result.pictures, fonts}));
          await finishCover(cover.file, book); await save(cover.file, FILES.cover); spine = cover.spine;
        }
        await timed('save', () => Promise.all(formats.map(f => save(result.files[f], `parts/${f}-${part}.pdf`))));
        await Promise.all([result.pictures, ...Object.values(result.files)].map(path => rm(path, {recursive: true, force: true})));
        partsDone++;
        await update({partsDone, links, spine, timings, stage: partsDone < parts ? 'pages' : 'join'});
      }
      await browser.close(); browser = null;
    }
    const files = [];
    for (const format of formats) {
      const output = join(temp, FILES[format]);
      const result = await timed('join', () => joinParts(Array.from({length: parts}, (_, n) => async () => (await bucket.file(`${base}parts/${format}-${n}.pdf`).download())[0]), output, {format, book, total: pages.length, links}));
      await timed('save', () => save(output, FILES[format]));
      files.push({kind: format, ...result});
      await rm(output, {force: true});
    }
    if (formats.includes('print')) files.splice(1, 0, {kind: 'cover', pages: 1, size: Number((await bucket.file(base + FILES.cover).getMetadata())[0].size) || 0});
    await update({status: 'ready', stage: 'done', files, spine, timings, finishedAt: now(), lease: '', error: ''});
    await clear(made);
    return 'ready';
  } catch (error) {
    const code = error instanceof BookError ? error.code : 'BOOK_FAILED';
    if (code === 'BOOK_SUPERSEDED') {
      // The teacher deleted the book while it was being made: leave no files behind.
      if (!(await ref.get()).exists) await clear([...made, ...Object.values(FILES), 'snapshot.json']);
      return 'superseded';
    }
    if (!(error instanceof BookError)) console.error('book failed', error instanceof Error ? error.message.slice(0, 300) : 'unknown');
    // Unknown trouble is tried again a few times before the teacher is asked to look.
    const again = code === 'BOOK_CONTINUE' || (error instanceof BookError ? error.retryable : true) && job.attempts < 4;
    await db.runTransaction(async tx => {
      const value = (await tx.get(ref)).data();
      if (value?.lease !== token || value.status !== 'working') return;
      tx.update(ref, {status: again ? 'queued' : 'failed', error: again ? '' : code, broken: error.detail || [], timings, lease: '', leaseUntil: 0, updatedAt: now(), ...(code === 'BOOK_CONTINUE' ? {attempts: 0} : {})});
    });
    if (again) throw new BookError(code, true);
    return 'failed';
  } finally {
    clearInterval(heartbeat);
    await browser?.close().catch(() => {});
    if (temp) await rm(temp, {recursive: true, force: true}).catch(() => {});
  }
}
