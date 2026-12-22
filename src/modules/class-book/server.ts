import 'server-only';
import {bucket, classBookBucket, cloudAccessToken, db} from '@/lib/server/admin';
import {ApiError, id} from '@/lib/server/policy';
import {stableReadUrl} from '@/lib/server/signed-urls';
import type {BookItem} from '../class-artbook/types';
import {gather, hash, overview, staleReasons, type BookHost} from '../class-artbook/source';
import {planPages, pageWorks, coverWorks} from './print/layout.mjs';
import {previewHtml, previewPages} from './print/book-html.mjs';
import {ACTIVE_LIMIT, JOB_LIMIT, KEEP_DAYS, WORK_LIMIT, bookInput, estimateSeconds, fileName, jobView, periodLabel, type StoredJob} from './policy';
import type {BookFormat, BookHome, BookInput, BookJobView, BookPreview} from './types';

/**
 * 문집 만들기. The web server checks ownership, freezes what goes in the book and puts one job in a queue; the private
 * worker (workers/book) draws the PDFs, so nobody has to keep a screen open. Own data: classBooks/{id} and
 * class-artbooks/books/{uid}/{id}/ in the books bucket. Exhibitions are only read, with the readers of 우리 반 작품집.
 */
type Work = {id: string; title: string; date: string; room: string; text: string; maker: string; wide: boolean; src: string};
type Section = {name: string; number: number; shared?: boolean; works: Work[]};
type Book = {kind: BookInput['kind']; template: string; title: string; className: string; year: string; period: string; teacher: string; letter: string; closing: string; sections: Section[]};
type Source = Pick<BookItem, 'roomId' | 'artworkId' | 'studentId' | 'sourcePath' | 'origin' | 'ref'> & {id: string};
type Snapshot = {schema: 1; book: Book; formats: BookFormat[]; sources: Source[]};
const jobs = () => db().collection('classBooks'), now = () => new Date().toISOString();
const folder = (uid: string, job: string) => `class-artbooks/books/${uid}/${job}/`;
const FILES = {print: 'print-inner.pdf', cover: 'print-cover.pdf', ebook: 'ebook.pdf'} as const;

async function config() {
  const v = (await db().doc('runtimeConfig/bookProcessing').get()).data();
  if (!v?.enabled) return null;
  if (!/^[a-z][a-z0-9-]+$/.test(v.projectId) || !/^https:\/\/[a-z0-9.-]+\.run\.app$/.test(v.workerUrl) || !v.invokerServiceAccount?.endsWith(`@${v.projectId}.iam.gserviceaccount.com`) || !/^[-a-z0-9]+$/.test(v.location) || !/^[-a-z0-9]+$/.test(v.queue)) return null;
  return v;
}
async function dispatch(job: string, version: number) {
  try {
    const c = await config();
    if (!c) throw Error('not configured');
    const parent = `projects/${c.projectId}/locations/${c.location}/queues/${c.queue}`;
    const response = await fetch(`https://cloudtasks.googleapis.com/v2/${parent}/tasks`, {method: 'POST', headers: {Authorization: `Bearer ${await cloudAccessToken()}`, 'Content-Type': 'application/json'}, signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({task: {name: `${parent}/tasks/book-${job}-${version}`, dispatchDeadline: '1800s', httpRequest: {httpMethod: 'POST', url: c.workerUrl + '/process', headers: {'Content-Type': 'application/json'}, body: Buffer.from(JSON.stringify({jobId: job, version})).toString('base64'), oidcToken: {serviceAccountEmail: c.invokerServiceAccount, audience: c.workerUrl}}}})});
    if (!response.ok && response.status !== 409) throw Error('queue ' + response.status);
    await jobs().doc(job).update({dispatchError: false});
  } catch (error) {
    console.error('[class-book:dispatch]', error instanceof Error ? error.message : 'unknown');
    await jobs().doc(job).update({dispatchError: true}).catch(() => {});
  }
}

async function compose(host: BookHost, input: BookInput) {
  const rooms = (await db().collection('exhibitions').where('classId', '==', host.classId).get()).docs.filter(d => d.data().ownerUid === host.ctx.uid && ['open', 'closed'].includes(d.data().status));
  if (!rooms.length) throw new ApiError(400, '열었거나 마감한 전시실이 아직 없어요.');
  const items = await gather(host, {roomIds: rooms.map(d => d.id), studentIds: input.studentId ? [input.studentId] : [], from: input.from, to: input.to, exclude: [], homework: false, board: false}, {mode: input.kind === 'class' ? 'class' : 'students', unlinked: true});
  if (!items.length) throw new ApiError(400, '이 기간에 전시실에 걸린 승인 작품이 없어요. 숙제를 넣으려면 숙제 화면에서 "전시실로 보내기"를 먼저 눌러 주세요.');
  if (items.length > WORK_LIMIT) throw new ApiError(413, `작품이 ${items.length}점이에요. 한 권에 ${WORK_LIMIT}점까지 담을 수 있어요. 기간을 나누어 주세요.`);
  const groups = new Map<string, Section>(), sources: Source[] = [], thumbs = new Map<string, string>();
  items.forEach((item, n) => {
    const key = item.studentId, workId = 'w' + n;
    if (!groups.has(key)) groups.set(key, key ? {name: item.studentName || '이름 없는 작가', number: item.studentNumber, works: []} : {name: '함께 만든 작품', number: 0, shared: true, works: []});
    groups.get(key)!.works.push({id: workId, title: item.title, date: item.date, room: item.roomTitle, text: item.description.trim().slice(0, 1500), maker: key ? '' : item.artistName, wide: item.width >= item.height, src: ''});
    sources.push({id: workId, roomId: item.roomId, artworkId: item.artworkId, studentId: item.studentId, sourcePath: item.sourcePath, origin: item.origin, ref: item.ref});
    thumbs.set(workId, item.thumbnailPath);
  });
  const sections = [...groups.values()].sort((a, b) => Number(!!a.shared) - Number(!!b.shared) || a.number - b.number || a.name.localeCompare(b.name, 'ko'));
  const book: Book = {kind: input.kind, template: input.template, title: input.title, className: host.className, year: input.from.slice(0, 4), period: periodLabel(input.from, input.to), teacher: input.teacher, letter: input.letter, closing: input.closing, sections};
  return {book, sources, thumbs, pages: planPages(book).length};
}

export async function preview(host: BookHost, raw: unknown): Promise<BookPreview> {
  const input = bookInput(raw), {book, thumbs, pages, sources} = await compose(host, input);
  const shown = new Set<string>([...coverWorks(book).map((w: any) => w.id as string), ...previewPages(book).flatMap((p: any) => pageWorks(p).map((w: any) => w.id as string))]);
  const urls = new Map(await Promise.all([...shown].map(async key => [key, await stableReadUrl(thumbs.get(key)!).catch(() => '')] as const)));
  return {works: sources.length, pages, estimate: estimateSeconds(sources.length, pages, input.formats.length), html: previewHtml(book, (w: Work) => urls.get(w.id) || '')};
}

/** Links the worker reads the pictures with. Signed for a week, the longest a retried job can live. */
async function signPictures(book: Book, sources: Source[]) {
  const paths = new Map(sources.map(s => [s.id, s.sourcePath])), works = book.sections.flatMap(s => s.works), expires = Date.now() + 6.5 * 86_400_000;
  for (let i = 0; i < works.length; i += 50) await Promise.all(works.slice(i, i + 50).map(async w => {[w.src] = await bucket().file(paths.get(w.id)!).getSignedUrl({version: 'v4', action: 'read', expires});}));
}
const writeSnapshot = (uid: string, job: string, snapshot: Snapshot) => classBookBucket().file(folder(uid, job) + 'snapshot.json').save(JSON.stringify(snapshot), {resumable: false, metadata: {contentType: 'application/json', cacheControl: 'private,no-store'}});
const readSnapshot = async (uid: string, job: string): Promise<Snapshot> => JSON.parse((await classBookBucket().file(folder(uid, job) + 'snapshot.json').download())[0].toString('utf8'));
const removeFiles = (uid: string, job: string) => classBookBucket().deleteFiles({prefix: folder(uid, job), force: true});

const owned = async (host: BookHost) => (await jobs().where('ownerUid', '==', host.ctx.uid).get()).docs;
export async function createJob(host: BookHost, body: Record<string, unknown>): Promise<{job: BookJobView}> {
  const job = id(body.requestId, '작업 번호'), input = bookInput(body.input), requestHash = hash(JSON.stringify({classId: host.classId, input}));
  const old = (await jobs().doc(job).get()).data() as StoredJob | undefined;
  if (old) {
    if (old.ownerUid !== host.ctx.uid || old.requestHash !== requestHash) throw new ApiError(409, '새 작업으로 다시 시도해 주세요.');
    return {job: jobView(job, old)};
  }
  if (!await config()) throw new ApiError(503, '문집 제작 서버를 준비하고 있어요. 미리보기는 지금도 볼 수 있어요.', 'BOOK_NOT_CONFIGURED');
  const mine = (await owned(host)).map(d => d.data() as StoredJob);
  if (mine.length >= JOB_LIMIT) throw new ApiError(409, `문집은 ${JOB_LIMIT}개까지 보관해요. 받은 문집을 지운 뒤 다시 만들어 주세요.`);
  if (mine.filter(j => ['queued', 'working'].includes(j.status)).length >= ACTIVE_LIMIT) throw new ApiError(409, `한 번에 ${ACTIVE_LIMIT}권까지 만들 수 있어요. 만들고 있는 문집이 끝난 뒤 눌러 주세요.`);
  const {book, sources, pages} = await compose(host, input);
  await signPictures(book, sources);
  const at = now(), stored: StoredJob = {
    ownerUid: host.ctx.uid, classId: host.classId, title: input.title, kind: input.kind, studentId: input.studentId, studentName: input.kind === 'student' ? book.sections[0].name : '', status: 'queued', version: 0, requestHash,
    works: sources.length, pages, parts: 0, partsDone: 0, estimate: estimateSeconds(sources.length, pages, input.formats.length), createdAt: at, updatedAt: at, startedAt: '', finishedAt: '', expiresAt: new Date(Date.now() + KEEP_DAYS * 86_400_000).toISOString(),
    leaseUntil: 0, lease: '', files: [], spine: 0, error: '', broken: [], dispatchError: false, attempts: 0,
  };
  await writeSnapshot(host.ctx.uid, job, {schema: 1, book, formats: input.formats, sources});
  await jobs().doc(job).create(stored).catch(async error => {if (!(await jobs().doc(job).get()).exists) await removeFiles(host.ctx.uid, job).catch(() => {}); throw error;});
  await dispatch(job, 0);
  return jobStatus(host, job);
}
async function load(host: BookHost, job: string) {
  const j = (await jobs().doc(id(job)).get()).data() as StoredJob | undefined;
  if (!j || j.ownerUid !== host.ctx.uid || j.classId !== host.classId) throw new ApiError(404, '문집을 찾을 수 없어요.');
  return j;
}
export const jobStatus = async (host: BookHost, job: string) => ({job: jobView(job, await load(host, job))});

/** Books past their keeping period go when the list opens. */
async function listJobs(host: BookHost) {
  const rows: BookJobView[] = [];
  for (const doc of await owned(host)) {
    const j = doc.data() as StoredJob;
    if (Date.parse(j.expiresAt) < Date.now() && j.leaseUntil < Date.now()) {
      try {await removeFiles(host.ctx.uid, doc.id); await doc.ref.delete();} catch {console.error('[class-book:purge] deferred');}
    } else if (j.classId === host.classId) rows.push(jobView(doc.id, j));
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function home(host: BookHost): Promise<BookHome> {
  const [data, list, ready] = await Promise.all([overview(host), listJobs(host), config()]);
  return {classId: host.classId, className: host.className, ready: !!ready, jobs: list, keepDays: KEEP_DAYS, jobLimit: JOB_LIMIT, students: data.students.map(({id: key, name, number, works}) => ({id: key, name, number, works})), works: data.rooms.reduce((n, r) => n + r.approved, 0)};
}
export const jobList = async (host: BookHost) => ({jobs: await listJobs(host)});

/** Goes on from the last finished part. When pictures could not be read, the book is made again without them. */
export async function retryJob(host: BookHost, job: string) {
  const before = await load(host, job);
  if (!jobView(job, before).retryable) return {job: jobView(job, before)};
  if (!await config()) throw new ApiError(503, '문집 제작 서버를 준비하고 있어요.', 'BOOK_NOT_CONFIGURED');
  const snapshot = await readSnapshot(host.ctx.uid, job), broken = new Set((before.broken || []).map(b => b.id));
  if (broken.size) {
    snapshot.sources = snapshot.sources.filter(s => !broken.has(s.id));
    snapshot.book.sections = snapshot.book.sections.map(s => ({...s, works: s.works.filter(w => !broken.has(w.id))})).filter(s => s.works.length);
    if (!snapshot.sources.length) throw new ApiError(409, '담을 수 있는 작품이 남지 않았어요.');
  }
  await signPictures(snapshot.book, snapshot.sources);
  const version = await db().runTransaction(async tx => {
    const ref = jobs().doc(job), v = (await tx.get(ref)).data() as StoredJob | undefined;
    if (!v || v.version !== before.version || !jobView(job, v).retryable) return null;
    tx.update(ref, {status: 'queued', version: v.version + 1, lease: '', leaseUntil: 0, error: '', broken: [], attempts: 0, dispatchError: false, startedAt: '', updatedAt: now(), ...(broken.size ? {partsDone: 0, parts: 0, links: [], works: snapshot.sources.length, pages: planPages(snapshot.book).length} : {})});
    return v.version + 1;
  });
  if (version !== null) {await writeSnapshot(host.ctx.uid, job, snapshot); await dispatch(job, version);}
  return jobStatus(host, job);
}

export async function downloadLink(host: BookHost, job: string, kind: unknown) {
  const j = await load(host, job);
  if (j.status !== 'ready' || !j.files.some(f => f.kind === kind)) throw new ApiError(409, '문집이 아직 준비되지 않았어요.');
  const {sources} = await readSnapshot(host.ctx.uid, job);
  // A work taken down after the book was made must not go out in a new copy.
  for (let i = 0; i < sources.length; i += 200)
    if ((await staleReasons(host, sources.slice(i, i + 200) as unknown as BookItem[])).some(Boolean)) throw new ApiError(409, '책에 담긴 작품 중에 승인이 취소되거나 지워진 것이 있어요. 문집을 새로 만들어 주세요.');
  const name = fileName(j.title, j.studentName, String(kind));
  const [url] = await classBookBucket().file(folder(host.ctx.uid, job) + FILES[kind as keyof typeof FILES]).getSignedUrl({version: 'v4', action: 'read', expires: Date.now() + 10 * 60_000, responseDisposition: `attachment; filename="book.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`});
  return {url};
}
export async function deleteJob(host: BookHost, job: string) {
  await load(host, job);
  // The record goes first: a running worker sees it missing, stops and clears its own files.
  await jobs().doc(job).delete();
  await removeFiles(host.ctx.uid, job);
  return {deleted: true};
}
