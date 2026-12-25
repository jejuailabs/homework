import 'server-only';
import {bucket, classBookBucket, cloudAccessToken, db} from '@/lib/server/admin';
import {ApiError, id} from '@/lib/server/policy';
import {stableReadUrl} from '@/lib/server/signed-urls';
import type {BookItem} from '../class-artbook/types';
import {gather, hash, overview, staleReasons, type BookHost, type Gathered} from '../class-artbook/source';
import {autoTags, effectiveTags} from '@/lib/exhibition-tags';
import {listClassWorks} from '../work-map/server';
import {addedItems, addedStale, isAdded} from './added';
import {drawerWorks} from './drawer';
import {planPages, pageWorks, coverWorks} from './print/layout.mjs';
import {previewHtml, previewPages} from './print/book-html.mjs';
import type {ListedWork} from '../work-map/types';
import {ACTIVE_LIMIT, JOB_LIMIT, KEEP_DAYS, WORK_LIMIT, VIEW_BATCH, bookInput, estimateSeconds, fileName, jobView, periodLabel, skipOf, type StoredJob} from './policy';
import type {BookFormat, BookHome, BookInput, BookJobView, BookPreview, DrawerLook, Skip, Topic, TopicList, WorkView} from './types';

/**
 * 문집 만들기. The web server checks ownership, freezes what goes in the book and puts one job in a queue; the private
 * worker (workers/book) draws the PDFs, so nobody has to keep a screen open. Own data: classBooks/{id} and
 * class-artbooks/books/{uid}/{id}/ in the books bucket. Exhibitions are only read, with the readers of 우리 반 작품집;
 * pictures added for the book alone are in added.ts, and what the teacher left out last time in classBookPicks/{classId}.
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

/** Everything that may go in a book: the works in open and closed rooms, and the pictures added for the book. */
async function candidates(host: BookHost, {studentId, from, to, mode}: {studentId: string; from: string; to: string; mode: 'class' | 'students'}): Promise<Gathered[]> {
  const rooms = (await db().collection('exhibitions').where('classId', '==', host.classId).get()).docs.filter(d => d.data().ownerUid === host.ctx.uid && ['open', 'closed'].includes(d.data().status));
  const [hung, added] = await Promise.all([
    gather(host, {roomIds: rooms.map(d => d.id), studentIds: studentId ? [studentId] : [], from, to, exclude: [], homework: false, board: false}, {mode, unlinked: true}),
    addedItems(host),
  ]);
  return [...hung, ...added.filter(i => i.date >= from && i.date <= to && (mode === 'class' || !!i.studentId) && (!studentId || i.studentId === studentId))].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}
/** One homework in one room, one room's own works, or one batch of added pictures. */
const topicOf = (i: Gathered) => isAdded(i) ? 'add~' + i.roomId : i.pick?.assignmentId ? `${i.roomId}~${i.pick.assignmentId}` : i.roomId;
const chosen = (items: Gathered[], {skip, only}: Pick<BookInput, 'skip' | 'only'>) => {if (only) {const keys = new Set(only); return items.filter(i => keys.has(i.key));} const topics = new Set(skip.topics), works = new Set(skip.works); return items.filter(i => !works.has(i.key) && !topics.has(topicOf(i)));};

/** The list the teacher checks before making a book. Pictures are asked for only when a topic is opened. */
export async function topicList(host: BookHost): Promise<TopicList> {
  const [topics, saved, drawer] = await Promise.all([listClassWorks(host).then(works => works ? fromMap(works) : fromOriginals(host)), picks(host).get(), drawerWorks(host)]), v = saved.data();
  return {topics: topics.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'ko')), skip: v?.ownerUid === host.ctx.uid ? {topics: v!.topics ?? [], works: v!.works ?? []} : {topics: [], works: []}, drawer};
}
/** The list off the ontology, so the teacher and Berry look at the same works and the same hashtags. */
function fromMap(works: ListedWork[]): Topic[] {
  const topics = new Map<string, Topic>();
  for (const w of works) {
    if (!topics.has(w.topic)) topics.set(w.topic, {key: w.topic, title: w.topicTitle, room: w.room, made: w.made, date: w.date, works: [], tags: []});
    const topic = topics.get(w.topic)!; topic.date = w.date; topic.tags = [...new Set([...topic.tags!, ...w.tags])];
    topic.works.push({key: w.key, title: w.title, who: w.who, studentId: w.studentId, date: w.date, ...(w.kind === 'video' ? {video: true} : {}), ...(w.hasText ? {text: true} : {}), ...(w.hasSound ? {sound: true} : {})});
  }
  return [...topics.values()];
}
/** The same list read from the rooms themselves, while the ontology has not caught up with a change or cannot be reached. */
async function fromOriginals(host: BookHost): Promise<Topic[]> {
  const items = await candidates(host, {studentId: '', from: '0000-01-01', to: '9999-12-31', mode: 'class'});
  const homework = [...new Set(items.map(i => i.pick?.assignmentId).filter((v): v is string => !!v))];
  const rooms = [...new Set(items.filter(i => !isAdded(i)).map(i => i.roomId))], read = async (kind: string, ids: string[]) => new Map((ids.length ? await db().getAll(...ids.map(i => db().doc(`${kind}/${i}`))) : []).filter(d => d.exists).map(d => [d.id, d.data()!]));
  const [tasks, halls] = await Promise.all([read('assignments', homework), read('exhibitions', rooms)]);
  const topics = new Map<string, Topic>();
  for (const i of items) {
    const key = topicOf(i), task = i.pick?.assignmentId;
    if (!topics.has(key)) topics.set(key, {key, title: String(task && tasks.get(task)?.title || '') || i.roomTitle, room: i.roomTitle, made: isAdded(i) ? 'added' : task ? 'homework' : 'exhibition', date: i.date, works: [],
      tags: [...new Set([...(halls.has(i.roomId) ? effectiveTags(halls.get(i.roomId)!) : isAdded(i) ? autoTags({title: i.title}) : []), ...(task && tasks.has(task) ? autoTags(tasks.get(task)!) : [])])]});
    const topic = topics.get(key)!; topic.date = i.date;
    topic.works.push({key: i.key, title: i.title, who: i.studentName || i.artistName, studentId: i.studentId, date: i.date, ...(i.pick?.video ? {video: true} : {}), ...(i.description.trim() ? {text: true} : {}), ...(i.pick?.sound ? {sound: true} : {})});
  }
  return [...topics.values()];
}
/** The drawer on 작품전시: how many of its works still hang, and the last few. */
export async function drawerLook(host: BookHost): Promise<DrawerLook> {
  const {topics, drawer} = await topicList(host), there = new Set(topics.flatMap(t => t.works.map(w => w.key))), works = drawer.filter(k => there.has(k)), last = works.slice(-5).reverse();
  const views = new Map(last.length ? (await workViews(host, last)).items.map(v => [v.key, v]) : []);
  return {count: works.length, latest: last.flatMap(k => views.get(k) ?? [])};
}
const picks = (host: BookHost) => db().doc('classBookPicks/' + host.classId);
/** Kept for the class, so next time the teacher goes on from here. */
export async function savePicks(host: BookHost, raw: unknown) {
  await picks(host).set({ownerUid: host.ctx.uid, classId: host.classId, ...skipOf(raw), updatedAt: now()});
  return {saved: true};
}
export async function workViews(host: BookHost, raw: unknown): Promise<{items: WorkView[]}> {
  const {works: keys} = skipOf({topics: [], works: raw});
  if (!keys.length || keys.length > VIEW_BATCH) throw new ApiError(400, '작품을 다시 골라 주세요.');
  const added = keys.filter(k => k.startsWith('add:')), hung = keys.filter(k => !k.startsWith('add:')), roomIds = [...new Set(hung.map(k => k.split(':')[0]))];
  const [rooms, docs, extra] = await Promise.all([
    roomIds.length ? db().getAll(...roomIds.map(r => db().doc('exhibitions/' + r))) : [], hung.length ? db().getAll(...hung.map(k => {const [r, a] = k.split(':'); return db().doc(`exhibitions/${r}/artworks/${a}`);})) : [], added.length ? addedItems(host) : [],
  ]);
  const mine = new Set(rooms.filter(r => {const v = r.data(); return !!v && v.ownerUid === host.ctx.uid && v.classId === host.classId && ['open', 'closed'].includes(v.status);}).map(r => r.id));
  const found: {key: string; thumb: string; full: string; video: string; text: string}[] = [];
  hung.forEach((key, n) => {const a = docs[n].data(); if (a && mine.has(key.split(':')[0]) && a.status === 'approved' && a.displayPath) found.push({key, thumb: a.thumbnailPath || a.displayPath, full: a.displayPath, video: a.videoPath || '', text: String(a.description || '')});});
  extra.filter(i => added.includes(i.key)).forEach(i => found.push({key: i.key, thumb: i.thumbnailPath, full: i.sourcePath, video: '', text: ''}));
  const link = (path: string) => path ? stableReadUrl(path).catch(() => '') : '';
  return {items: await Promise.all(found.map(async f => {const [thumb, full, video] = await Promise.all([link(f.thumb), link(f.full), link(f.video)]); return {...f, thumb, full, video};}))};
}

async function compose(host: BookHost, input: BookInput) {
  const all = await candidates(host, {studentId: input.studentId, from: input.from, to: input.to, mode: input.kind === 'class' ? 'class' : 'students'}), items = chosen(all, input);
  if (!all.length) throw new ApiError(400, '이 기간에 담을 작품이 없어요. 숙제를 넣으려면 숙제 화면에서 "전시실로 보내기"를 먼저 눌러 주세요.');
  if (!items.length) throw new ApiError(400, '고른 작품이 없어요. 문집에 넣을 작품을 골라 주세요.');
  if (items.length > WORK_LIMIT) throw new ApiError(413, `작품이 ${items.length}점이에요. 한 권에 ${WORK_LIMIT}점까지 담을 수 있어요. 뺄 작품을 더 고르거나 기간을 나누어 주세요.`);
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
  const [added, hung] = [sources.filter(isAdded), sources.filter(s => !isAdded(s))];
  if (await addedStale(host, added)) throw new ApiError(409, '책에 담긴 작품 중에 지워진 것이 있어요. 문집을 새로 만들어 주세요.');
  for (let i = 0; i < hung.length; i += 200)
    if ((await staleReasons(host, hung.slice(i, i + 200) as unknown as BookItem[])).some(Boolean)) throw new ApiError(409, '책에 담긴 작품 중에 승인이 취소되거나 지워진 것이 있어요. 문집을 새로 만들어 주세요.');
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
