import 'server-only';
import {createHash, randomUUID} from 'node:crypto';
import {NextResponse, after} from 'next/server';
import {auth, bucket, db} from '@/lib/server/admin';
import {runMeteredAi} from '@/lib/server/ai';
import {AiError, providerFailure, readBoundedJson} from '@/lib/server/ai-policy';
import {assertOrigin, getContext, type Context} from '@/lib/server/auth';
import {hangStoredImage, storedImageUploadId, studentsWithWork} from '@/lib/server/exhibitions';
import {boardRoomValue, exhibitionRoomValue} from '@/lib/server/homework-sync';
import {ApiError, id, isAdmin, text} from '@/lib/server/policy';
import {stableReadUrl} from '@/lib/server/signed-urls';
import {artworkToday} from '@/lib/exhibition-metadata';
import {attachmentBytes} from '@/modules/attachments/server';
import {postWorks} from './board';
import {BOOKS, bookFile, bookPage, bookPath, type FileKind} from './book';
import {validDrops} from './engine/drops';
import {LINE, shapeOf} from './engine/size';
import type {Level} from './flat';
import {fromLines, fromPhoto, photoForAi, sheetPhoto, workThumb, type Made} from './make';
import {linePrompt} from './prompt';
import {
  ColoringError, HANG_STEP, MAX_PHOTO, MAX_SHEETS, MAX_WORK, MIN_CELLS, costsOne, drawBlock, isStale, levelInput, methodInput, progressInput, quotaOf, sizeInput, titleInput, toHang, toPost, workKey,
  type Files, type Method, type QuotaDoc, type SheetDoc, type TaskDoc, type WorkDoc,
} from './policy';

/**
 * 컬러링 서버. `coloringSheets/{id}`(선생님이 만든 도안), `coloringTasks/{id}`(반에 나눠 준 컬러링), `coloringWorks/{과제}_{학생}`(아이마다의 그림), `coloringQuota/{선생님}`(AI 도안 수).
 * 사진과 완성한 그림은 브라우저가 저장소로 바로 올리고, 여기에는 주소만 온다. 화면과 베리가 같은 문을 쓴다.
 * 만든 도안과 아이들 그림은 저절로 지우지 않는다. 지우기는 목록에서 내리는 것이다.
 */
type Data = Record<string, unknown>;
type Row<T> = T & {id: string};
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const now = () => new Date().toISOString();
const sheets = () => db().collection('coloringSheets');
const tasks = () => db().collection('coloringTasks');
const works = () => db().collection('coloringWorks');
const quotaRef = (uid: string) => db().doc(`coloringQuota/${uid}`);
const row = <T,>(doc: FirebaseFirestore.DocumentSnapshot) => ({id: doc.id, ...doc.data() as T});
const gone = (what: string) => new ApiError(404, `${what} 찾을 수 없어요.`, 'NOT_FOUND');
export const coloringOpen = () => process.env.COLORING_DISABLED !== 'true';
const aiReady = () => Boolean(process.env.OPENAI_API_KEY?.trim());
const aiModel = () => process.env.OPENAI_COLORING_MODEL?.trim() || 'gpt-image-2.5-sunburst';

async function body(request: Request): Promise<Data> {
  const raw = await request.text();
  if (raw.length > 80_000) throw new ApiError(413, '내용이 너무 커요.');
  try {const value = JSON.parse(raw || '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) return value;} catch {}
  throw new ApiError(400, '입력 내용을 확인해 주세요.');
}
const requestDoc = (uid: string, kind: string, input: Data) => createHash('sha256').update(`${uid}:${kind}:${text(input.requestId ?? randomUUID(), '요청 번호', 100)}`).digest('hex').slice(0, 28);
const signedUpload = async (path: string, size: number) => (await bucket().file(path).getSignedUrl({version: 'v4', action: 'write', expires: Date.now() + 15 * 60_000, contentType: 'image/jpeg', extensionHeaders: {'content-length': String(size)}}))[0];
/** 올라온 파일을 약속한 크기와 견주고 읽는다. */
async function uploaded(path: string, size: number) {
  // 한 반이 한꺼번에 내면 저장소가 한 번쯤 대답을 놓친다. 잠깐 뒤 한 번 더 물어보고 나서 없다고 한다.
  const file = bucket().file(path), look = () => file.getMetadata();
  const [metadata] = await look().catch(async error => {console.warn('Coloring upload lookup retried', (error as {code?: unknown}).code ?? (error as Error).message); await new Promise(done => setTimeout(done, 700)); return look();}).catch(() => {throw new ApiError(409, '사진이 아직 다 올라오지 않았어요. 다시 시도해 주세요.', 'UPLOAD_INCOMPLETE');});
  if (Number(metadata.size) !== size) throw new ApiError(400, '사진이 온전히 올라오지 않았어요. 다시 올려 주세요.', 'UPLOAD_MISMATCH');
  return (await file.download())[0];
}

// ---- 선생님: 도안 ----
export async function ownedClass(uid: string, classId: unknown) {
  const doc = await db().doc(`classes/${id(classId, '학급')}`).get(), data = doc.data();
  if (!data || data.ownerUid !== uid || data.adminStatus === 'archived') throw gone('학급을');
  return {id: doc.id, name: String(data.name ?? ''), data};
}
async function ownedSheet(uid: string, sheetId: unknown): Promise<Row<SheetDoc>> {
  const doc = await sheets().doc(id(sheetId, '도안')).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid || doc.data()!.deletedAt) throw gone('도안을');
  return row<SheetDoc>(doc);
}
export async function ownedTask(uid: string, taskId: unknown): Promise<Row<TaskDoc>> {
  const doc = await tasks().doc(id(taskId, '컬러링')).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid || doc.data()!.deletedAt) throw gone('컬러링을');
  return row<TaskDoc>(doc);
}
const fileUrls = async (files: Files) => ({line: await stableReadUrl(files.line), map: await stableReadUrl(files.map), small: await stableReadUrl(files.small)});
const bookUrls = (bookId: string) => ({line: bookFile(bookId, 'line'), map: bookFile(bookId, 'map'), small: bookFile(bookId, 'small')});
const sourceUrls = async (source: {bookId?: string | null; files: Files | null}) => source.bookId ? bookUrls(source.bookId) : source.files ? fileUrls(source.files) : null;
async function sheetView(sheet: Row<SheetDoc>) {
  const stale = isStale(sheet, Date.now());
  return {
    id: sheet.id, title: sheet.title, shape: sheet.shape, status: stale ? sheet.files ? 'ready' : 'failed' : sheet.status, error: stale ? '그리다가 끊겼어요. 다시 그려 주세요.' : sheet.error,
    method: sheet.method, level: sheet.level, drawing: stale ? null : sheet.drawing, cells: sheet.cells, draws: sheet.draws, charged: sheet.charged, files: sheet.files ? await fileUrls(sheet.files) : null, createdAt: sheet.createdAt,
  };
}
export async function quotaFor(uid: string) {return quotaOf((await quotaRef(uid).get()).data() as QuotaDoc | undefined);}
async function sheetList(uid: string) {
  const snap = await sheets().where('ownerUid', '==', uid).get();
  return snap.docs.map(doc => row<SheetDoc>(doc)).filter(sheet => !sheet.deletedAt && sheet.status !== 'waiting').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function createSheet(ctx: Context, input: Data) {
  const title = titleInput(input.title), shape = shapeOf(input.shape), size = sizeInput(input.size, MAX_PHOTO), key = requestDoc(ctx.uid, 'sheet', input), photo = `coloring/${ctx.uid}/${key}/photo.jpg`, stamp = now();
  if ((await sheetList(ctx.uid)).length >= MAX_SHEETS) throw new ApiError(409, `도안은 ${MAX_SHEETS}장까지 둘 수 있어요. 쓰지 않는 도안을 지워 주세요.`, 'SHEET_LIMIT');
  const sheet: SheetDoc = {ownerUid: ctx.uid, title, shape, photo, photoSize: size, status: 'waiting', error: null, method: null, level: 'normal', files: null, cells: 0, draws: 0, charged: false, drawId: null, drawingAt: null, drawing: null, createdAt: stamp, updatedAt: stamp, deletedAt: null};
  await sheets().doc(key).create({...sheet}).catch(error => {if ((error as {code?: unknown}).code !== 6) throw error;});
  return {id: key, uploadUrl: await signedUpload(photo, size)};
}

/** 베리에게 붙인 사진으로 빠른 색칠판을 만든다. 사진은 이미 저장소에 있어 다시 올리지 않는다. */
async function sheetFromAttachment(ctx: Context, input: Data) {
  const file = await attachmentBytes(ctx.uid, text(input.attachmentId, '사진', 100)), photo = file.kind === 'image' ? await sheetPhoto(file.bytes) : null;
  if (!photo) throw new ApiError(400, '이 사진은 쓸 수 없어요. 더 큰 JPG나 PNG 사진으로 붙여 주세요.', 'IMAGE_INVALID');
  const level = levelInput(input.level ?? 'normal'), made = await createSheet(ctx, {...input, shape: photo.shape, size: photo.jpeg.length});
  await bucket().file(`coloring/${ctx.uid}/${made.id}/photo.jpg`).save(photo.jpeg, {resumable: false, contentType: 'image/jpeg', metadata: {contentType: 'image/jpeg'}});
  const {run} = await startDraw(ctx.uid, made.id, {method: 'simple', level});
  return {id: made.id, run};
}

/** 그리기 시작. 오래 걸리는 일은 답을 보낸 뒤에 이어서 하고, 화면은 도안을 다시 물어 끝났는지 안다. */
export async function startDraw(uid: string, sheetId: string, input: Data) {
  const method = methodInput(input.method), level = levelInput(input.level), sheet = await ownedSheet(uid, sheetId), drawId = randomUUID().slice(0, 8), stamp = now();
  if (method === 'ai' && !aiReady()) throw new ApiError(503, '지금은 AI로 그릴 수 없어요. 빠른 색칠판을 써 주세요.', 'AI_NOT_CONFIGURED');
  const photo = await uploaded(sheet.photo, sheet.photoSize);
  await db().runTransaction(async tx => {
    const [doc, quotaDoc] = await Promise.all([tx.get(sheets().doc(sheet.id)), tx.get(quotaRef(uid))]), fresh = doc.data() as SheetDoc, quota = quotaDoc.data() as QuotaDoc | undefined;
    if (fresh.status === 'drawing' && !isStale(fresh, Date.now())) throw new ApiError(409, '지금 그리고 있어요. 잠시만 기다려 주세요.', 'DRAWING');
    if (method === 'ai') {
      const block = drawBlock(fresh, quotaOf(quota));
      if (block) throw new ApiError(409, block, 'COLORING_QUOTA');
      tx.set(quotaRef(uid), {ownerUid: uid, attempts: (quota?.attempts ?? 0) + 1, updatedAt: stamp}, {merge: true});
    }
    tx.update(doc.ref, {status: 'drawing', error: null, drawing: {method, level}, drawId, drawingAt: stamp, updatedAt: stamp});
  });
  return {run: () => draw(uid, {...sheet}, photo, drawId, method, level)};
}
async function draw(uid: string, sheet: Row<SheetDoc>, photo: Uint8Array, drawId: string, method: Method, level: Level) {
  const ref = sheets().doc(sheet.id);
  try {
    const made = method === 'simple' ? await fromPhoto(photo, sheet.shape, level) : await fromLines(await drawLines(uid, photo, sheet.shape, level, drawId), sheet.shape, level);
    if (made.cells < MIN_CELLS) throw new ApiError(422, '칸이 거의 나뉘지 않았어요. 색이 또렷한 사진으로 바꾸거나 다른 방법을 골라 주세요.', 'NO_CELLS');
    const files = await keepFiles(`coloring/${uid}/${sheet.id}/${drawId}`, made);
    await db().runTransaction(async tx => {
      const fresh = (await tx.get(ref)).data() as SheetDoc | undefined;
      if (!fresh || fresh.drawId !== drawId) return;
      // 이미 나눠 준 도안은 나눠 줄 때의 그림을 과제가 따로 쥐고 있어, 다시 그려도 아이들 그림이 어긋나지 않는다.
      tx.update(ref, {status: 'ready', error: null, drawing: null, method, level, files, cells: made.cells, draws: fresh.draws + (method === 'ai' ? 1 : 0), updatedAt: now()});
    });
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('Coloring draw failed', (error as Error).message);
    const reason = error instanceof ApiError ? error.message : '도안을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    await db().runTransaction(async tx => {
      const [doc, quota] = await Promise.all([tx.get(ref), tx.get(quotaRef(uid))]), fresh = doc.data() as SheetDoc | undefined;
      // 그려지지 않은 시도는 세지 않는다.
      if (method === 'ai') tx.set(quotaRef(uid), {attempts: Math.max(0, (quota.data()?.attempts ?? 1) - 1)}, {merge: true});
      if (fresh?.drawId === drawId) tx.update(ref, {status: fresh.files ? 'ready' : 'failed', error: reason, drawing: null, updatedAt: now()});
    }).catch(() => console.error('Coloring draw failure was not recorded'));
  }
}
async function keepFiles(folder: string, made: Made): Promise<Files> {
  const files = {line: `${folder}/line.webp`, map: `${folder}/cells.map`, small: `${folder}/small.webp`}, save = (path: string, bytes: Buffer, contentType: string) => bucket().file(path).save(bytes, {resumable: false, contentType, metadata: {contentType, cacheControl: 'private,max-age=31536000,immutable'}});
  await Promise.all([save(files.line, made.line, 'image/webp'), save(files.map, made.map, 'application/octet-stream'), save(files.small, made.small, 'image/webp')]);
  return files;
}
async function drawLines(uid: string, photo: Uint8Array, shape: SheetDoc['shape'], level: Level, drawId: string): Promise<Buffer> {
  const model = aiModel(), jpeg = await photoForAi(photo, shape);
  return runMeteredAi(uid, 'coloring-line', model, drawId, async observe => {
    const form = new FormData(), signal = AbortSignal.timeout(140_000);
    form.append('model', model); form.append('image[]', new Blob([Uint8Array.from(jpeg)], {type: 'image/jpeg'}), 'photo.jpg'); form.append('prompt', linePrompt(level));
    form.append('size', `${LINE[shape].w}x${LINE[shape].h}`); form.append('quality', 'medium'); form.append('output_format', 'png');
    let response: Response;
    try {response = await fetch('https://api.openai.com/v1/images/edits', {method: 'POST', headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`}, body: form, signal, cache: 'no-store'});}
    catch {throw new AiError(signal.aborted ? 504 : 503, 'AI가 그리는 데 너무 오래 걸렸어요. 다시 시도해 주세요.', signal.aborted ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE');}
    if (!response.ok) {
      const detail = await response.text().catch(() => ''); console.error(`Coloring provider ${response.status}`, detail.slice(0, 200));
      if (response.status === 400) throw new ApiError(422, '이 사진은 AI가 그리지 못했어요. 다른 사진으로 바꾸거나 빠른 색칠판을 써 주세요.', 'AI_REFUSED');
      throw providerFailure(response.status);
    }
    const payload = await readBoundedJson(response, 24 * 1024 * 1024) as {data?: {b64_json?: string}[]}, image = payload.data?.[0]?.b64_json;
    observe(payload);
    if (!image) throw new AiError(502, 'AI가 그림을 보내지 않았어요. 다시 시도해 주세요.', 'AI_INVALID_RESPONSE');
    return Buffer.from(image, 'base64');
  });
}

// ---- 선생님: 나눠 주기 ----
async function roster(classId: string) {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'character', 'disabled').get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? ''), character: String(doc.data().character ?? 'cat')})).sort((a, b) => a.number - b.number);
}
const worksOf = async (taskId: string) => (await works().where('taskId', '==', taskId).get()).docs.map(doc => row<WorkDoc>(doc));
async function taskCard(task: Row<TaskDoc>, all: WorkDoc[]) {
  return {id: task.id, title: task.title, status: task.status, shape: task.shape, cells: task.cells, small: (await sourceUrls(task))?.small ?? null, started: all.length, done: all.filter(work => work.status === 'done').length, room: task.room, board: task.board, createdAt: task.createdAt};
}
export async function classTasks(uid: string, classId: unknown) {
  const cls = await ownedClass(uid, classId), [snap, students] = await Promise.all([tasks().where('classId', '==', cls.id).get(), roster(cls.id)]);
  const rows = snap.docs.map(doc => row<TaskDoc>(doc)).filter(task => task.ownerUid === uid && !task.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {class: {id: cls.id, name: cls.name}, students: students.length, tasks: await Promise.all(rows.map(async task => taskCard(task, await worksOf(task.id))))};
}
/** 도안을 우리 반에 나눠 준다. AI 도안은 처음 나눠 줄 때 한 장으로 센다. */
export async function createTask(uid: string, input: Data) {
  const cls = await ownedClass(uid, input.classId), page = input.bookId === undefined || input.bookId === null ? null : bookPage(input.bookId), stamp = now(), ref = tasks().doc(requestDoc(uid, 'task', input));
  if (input.bookId && !page) throw gone('기본 도안을');
  const sheet = page ? null : await ownedSheet(uid, input.sheetId);
  if (sheet && !sheet.files) throw new ApiError(409, '도안이 아직 만들어지지 않았어요.', 'NOT_READY');
  const title = titleInput(input.title ?? page?.title ?? sheet?.title);
  await db().runTransaction(async tx => {
    const before = await tx.get(ref); if (before.exists) return;
    const [sheetDoc, quotaDoc] = sheet ? await Promise.all([tx.get(sheets().doc(sheet.id)), tx.get(quotaRef(uid))]) : [null, null], fresh = sheetDoc?.data() as SheetDoc | undefined;
    if (sheet && (!fresh?.files || fresh.deletedAt)) throw gone('도안을');
    if (fresh && costsOne(fresh)) {
      const quota = quotaDoc!.data() as QuotaDoc | undefined, view = quotaOf(quota);
      if (!view.left) throw new ApiError(409, `AI 도안 ${view.limit}개를 다 썼어요. 빠른 색칠판과 기본 도안은 계속 나눠 줄 수 있어요.`, 'COLORING_QUOTA');
      tx.set(quotaRef(uid), {ownerUid: uid, used: (quota?.used ?? 0) + 1, updatedAt: stamp}, {merge: true}); tx.update(sheetDoc!.ref, {charged: true, updatedAt: stamp});
    }
    const task: TaskDoc = {ownerUid: uid, classId: cls.id, title, sheetId: sheet?.id ?? null, bookId: page?.id ?? null, shape: fresh?.shape ?? 'wide', files: fresh?.files ?? null, cells: page?.cells ?? fresh!.cells, status: 'open', room: null, board: null, createdAt: stamp, updatedAt: stamp, deletedAt: null};
    tx.create(ref, {...task});
  });
  return {id: ref.id, title};
}
async function taskDetail(uid: string, taskId: string) {
  const task = await ownedTask(uid, taskId), [cls, students, all] = await Promise.all([ownedClass(uid, task.classId), roster(task.classId), worksOf(task.id)]), byStudent = new Map(all.map(work => [work.studentId, work]));
  return {
    class: {id: cls.id, name: cls.name}, task: {...await taskCard(task, all), classId: task.classId},
    students: await Promise.all(students.map(async student => {
      const work = byStudent.get(student.id);
      return {...student, progress: work?.progress ?? 0, status: work?.status ?? null, thumb: work?.thumb ? await stableReadUrl(work.thumb) : null, image: work?.image ? await stableReadUrl(work.image) : null, hung: !!work?.hung && work.hung.imageId === work.imageId, posted: !!work?.posted && work.posted.imageId === work.imageId};
    })),
  };
}
/** 베리가 읽는 진행: 그림 없이 얼마나 칠했는지만. */
export async function taskProgress(uid: string, taskId: unknown) {
  const task = await ownedTask(uid, taskId), [cls, students, all] = await Promise.all([ownedClass(uid, task.classId), roster(task.classId), worksOf(task.id)]), byStudent = new Map(all.map(work => [work.studentId, work]));
  const rows = students.map(student => {const work = byStudent.get(student.id); return {number: student.number, name: student.name, started: !!work, progress: work?.progress ?? 0, done: work?.status === 'done', hung: !!work?.hung && work.hung.imageId === work.imageId};});
  // 지금 누르면 걸릴 그림과 올라갈 그림의 수. 지운 전시실이면 처음부터 다시 걸린다.
  const active = all.filter(work => students.some(student => student.id === work.studentId)), room = task.room && (await db().doc(`exhibitions/${task.room.id}`).get()).exists ? task.room : null;
  return {cls: {id: cls.id, name: cls.name}, task: {...task, room}, students: rows, hangable: (roomId?: string) => toHang(active, roomId ?? room?.id ?? '').length, postable: (boardId?: string) => toPost(active, boardId ?? task.board?.id ?? '').length};
}
export const sheetSummaries = async (uid: string) => (await sheetList(uid)).map(sheet => ({id: sheet.id, title: sheet.title, status: isStale(sheet, Date.now()) ? sheet.files ? 'ready' as const : 'failed' as const : sheet.status, method: sheet.method, cells: sheet.cells, error: sheet.error, ready: !!sheet.files, costs: costsOne(sheet)}));
export const taskPlace = ownRoom;
export async function patchTask(uid: string, taskId: string, input: Data) {
  const task = await ownedTask(uid, taskId), next: Partial<TaskDoc> = {updatedAt: now()};
  if (Object.hasOwn(input, 'title')) next.title = titleInput(input.title);
  if (Object.hasOwn(input, 'status')) {if (input.status !== 'open' && input.status !== 'closed') throw new ApiError(400, '입력 내용을 확인해 주세요.'); next.status = input.status;}
  await tasks().doc(task.id).update(next);
  return {id: task.id, status: next.status ?? task.status, title: next.title ?? task.title};
}
/** 그림을 걸 전시실과 올릴 참여보드: 같은 반, 내 것만. */
async function places(uid: string, taskId: string) {
  const task = await ownedTask(uid, taskId), [rooms, boards] = await Promise.all(['exhibitions', 'participationBoards'].map(name => db().collection(name).where('classId', '==', task.classId).get()));
  const list = (snap: FirebaseFirestore.QuerySnapshot) => snap.docs.filter(doc => doc.data().ownerUid === uid && doc.data().status !== 'archived').sort((a, b) => String(b.data().createdAt).localeCompare(String(a.data().createdAt))).slice(0, 30).map(doc => ({id: doc.id, title: String(doc.data().title ?? '')}));
  return {rooms: list(rooms), boards: list(boards), room: task.room, board: task.board};
}
async function ownRoom(name: 'exhibitions' | 'participationBoards', roomId: unknown, task: TaskDoc) {
  const doc = await db().doc(`${name}/${id(roomId, name === 'exhibitions' ? '전시실' : '참여보드')}`).get(), data = doc.data();
  if (!data || data.ownerUid !== task.ownerUid || data.classId !== task.classId) throw gone(name === 'exhibitions' ? '전시실을' : '참여보드를');
  return {id: doc.id, title: String(data.title ?? '')};
}
/** 다 한 그림을 전시실에 건다. 한 번에 몇 점씩 걸고 남은 수를 돌려주므로, 화면은 0이 될 때까지 다시 부른다. */
export async function hangWorks(ctx: Context, taskId: string, input: Data, limit = HANG_STEP) {
  const task = await ownedTask(ctx.uid, taskId), cls = await ownedClass(ctx.uid, task.classId);
  let room = input.roomId ? await ownRoom('exhibitions', input.roomId, task) : task.room && (await db().doc(`exhibitions/${task.room.id}`).get()).exists ? task.room : null;
  if (!room) {
    // 새 전시실은 과제마다 하나. 지운 뒤 다시 걸면 새로 생긴다.
    room = {id: `coloring_${createHash('sha256').update(`${task.id}:${task.room?.id ?? ''}`).digest('hex').slice(0, 28)}`, title: task.title};
    await db().doc(`exhibitions/${room.id}`).create(exhibitionRoomValue({title: room.title, description: '', classId: cls.id, cls: cls.data, ownerUid: ctx.uid, theme: 'wall-dolsum'})).catch(error => {if ((error as {code?: unknown}).code !== 6) throw error;});
  }
  if (task.room?.id !== room.id) await tasks().doc(task.id).update({room, updatedAt: now()});
  const students = new Map((await roster(cls.id)).map(student => [student.id, student])), waiting = toHang(await worksOf(task.id), room.id).filter(work => students.has(work.studentId)), batch = waiting.slice(0, limit), roomId = room.id;
  const mine = new Set(batch.flatMap(work => [...(work.hung?.sources ?? []), `${work.id}_${work.imageId}`]).map(source => storedImageUploadId(ctx.uid, roomId, source))), busy = await studentsWithWork(roomId, mine);
  let hung = 0;
  const queue = [...batch], failures: string[] = [];
  const worker = async () => {
    for (let work = queue.shift(); work; work = queue.shift()) {
      try {
        const student = students.get(work.studentId)!, source = `${work.id}_${work.imageId}`, [bytes] = await bucket().file(work.image!).download();
        // 이 전시실에 다른 작품이 이미 걸린 아이는 바꿔 걸지 않고 이름으로 곁에 건다.
        await hangStoredImage(ctx, roomId, {id: source, bytes, contentType: 'image/jpeg', fileName: `${task.title}.jpg`}, {title: task.title, artistName: student.name, studentId: busy.has(student.id) ? '' : student.id, artworkDate: artworkToday(new Date(work.doneAt ?? Date.now()))});
        await works().doc(work.id).update({hung: {roomId, imageId: work.imageId, sources: [...new Set([...(work.hung?.sources ?? []), source])].slice(-20)}});
        hung += 1;
      } catch (error) {
        if (!(error instanceof ApiError)) console.error('Hanging a coloring failed', (error as Error).message);
        failures.push(error instanceof ApiError ? error.message : '그림을 걸지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  // `results`는 베리의 저장 카드가 읽는 모양이다: 몇 점이 걸리고 몇 점이 안 걸렸는지.
  return {room, hung, left: waiting.length - batch.length, failed: failures.length, reason: failures[0] ?? null, results: [...Array.from({length: hung}, () => ({ok: true})), ...failures.map(code => ({ok: false, code}))]};
}
async function shareToBoard(ctx: Context, taskId: string, input: Data) {
  const task = await ownedTask(ctx.uid, taskId), cls = await ownedClass(ctx.uid, task.classId);
  let board = input.boardId ? await ownRoom('participationBoards', input.boardId, task) : task.board && (await db().doc(`participationBoards/${task.board.id}`).get()).exists ? task.board : null;
  if (!board) {
    board = {id: `coloring_${createHash('sha256').update(`${task.id}:${task.board?.id ?? ''}`).digest('hex').slice(0, 28)}`, title: task.title};
    await db().doc(`participationBoards/${board.id}`).create(boardRoomValue({title: board.title, description: '', classId: cls.id, cls: cls.data, ownerUid: ctx.uid})).catch(error => {if ((error as {code?: unknown}).code !== 6) throw error;});
  }
  if (task.board?.id !== board.id) await tasks().doc(task.id).update({board, updatedAt: now()});
  const students = new Set((await roster(cls.id)).map(student => student.id)), waiting = toPost(await worksOf(task.id), board.id).filter(work => students.has(work.studentId));
  const posted = await postWorks(task, board.id, waiting);
  return {board, posted};
}
/** 관리자: 선생님에게 AI 도안을 더 준다. */
async function grant(ctx: Context, input: Data) {
  if (!isAdmin(ctx.role)) throw new ApiError(403, '관리자만 할 수 있어요.', 'FORBIDDEN');
  const email = text(input.email, '이메일', 200), more = Number(input.count);
  if (!Number.isInteger(more) || more < 1 || more > 200) throw new ApiError(400, '1개부터 200개까지 줄 수 있어요.');
  const user = await auth().getUserByEmail(email).catch(() => {throw gone('선생님 계정을');}), ref = quotaRef(user.uid);
  const extra = await db().runTransaction(async tx => {const before = Number((await tx.get(ref)).data()?.extra) || 0; tx.set(ref, {ownerUid: user.uid, extra: before + more, updatedAt: now()}, {merge: true}); return before + more;});
  return {email, extra};
}

// ---- 학생 ----
async function openTasks(ctx: Context) {
  const cls = (await db().doc(`classes/${ctx.classId}`).get()).data();
  if (!cls?.ownerUid || !coloringOpen()) return [];
  return (await tasks().where('classId', '==', ctx.classId).get()).docs.map(doc => row<TaskDoc>(doc)).filter(task => task.ownerUid === cls.ownerUid && !task.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function pupilTask(ctx: Context, taskId: string) {
  const doc = await tasks().doc(id(taskId, '컬러링')).get(), task = doc.exists ? row<TaskDoc>(doc) : null;
  if (!task || task.deletedAt || task.classId !== ctx.classId || !coloringOpen()) throw gone('컬러링을');
  const [cls, student] = await Promise.all([db().doc(`classes/${task.classId}`).get(), db().doc(`classes/${task.classId}/students/${ctx.studentId}`).get()]);
  if (cls.data()?.ownerUid !== task.ownerUid || !student.exists || student.data()?.disabled) throw gone('컬러링을');
  return task;
}
async function pupilHome(ctx: Context) {
  const list = await openTasks(ctx), mine = list.length ? await db().getAll(...list.map(task => works().doc(workKey(task.id, ctx.studentId!)))) : [];
  return {tasks: await Promise.all(list.map(async (task, index) => {
    const work = mine[index].data() as WorkDoc | undefined;
    return {id: task.id, title: task.title, status: task.status, shape: task.shape, small: (await sourceUrls(task))?.small ?? null, progress: work?.progress ?? 0, done: work?.status === 'done', thumb: work?.thumb ? await stableReadUrl(work.thumb) : null, room: work?.hung && task.room ? task.room : null};
  }))};
}
async function pupilDesk(ctx: Context, taskId: string) {
  const task = await pupilTask(ctx, taskId), work = (await works().doc(workKey(task.id, ctx.studentId!)).get()).data() as WorkDoc | undefined, files = await sourceUrls(task);
  if (!files) throw gone('도안을');
  return {me: ctx.studentId, task: {id: task.id, title: task.title, status: task.status, shape: task.shape}, files, work: {drops: work?.drops ?? '', done: work?.status === 'done', updatedAt: work?.updatedAt ?? null}};
}
/** 칠하는 동안의 저장. `base`는 이 화면이 마지막으로 본 저장 시각: 다른 기기에서 더 칠했으면 덮어쓰지 않는다. */
async function saveWork(ctx: Context, taskId: string, input: Data) {
  const task = await pupilTask(ctx, taskId);
  if (task.status !== 'open') throw new ApiError(409, '선생님이 이 컬러링을 마쳤어요. 더 칠할 수 없어요.', 'CLOSED');
  if (!validDrops(input.drops, task.shape)) throw new ApiError(400, '그림을 저장하지 못했어요.');
  const drops = input.drops, progress = progressInput(input.progress), ref = works().doc(workKey(task.id, ctx.studentId!)), stamp = now();
  await db().runTransaction(async tx => {
    const before = (await tx.get(ref)).data() as WorkDoc | undefined;
    if (before && input.force !== true && before.updatedAt !== input.base && before.drops !== drops) throw new ApiError(409, '다른 기기에서 칠한 그림이 있어요.', 'OTHER_DEVICE');
    if (before) tx.update(ref, {drops, progress, updatedAt: stamp});
    else tx.create(ref, {ownerUid: task.ownerUid, classId: task.classId, taskId: task.id, studentId: ctx.studentId!, drops, progress, status: 'drawing', image: null, thumb: null, imageId: null, doneAt: null, hung: null, posted: null, createdAt: stamp, updatedAt: stamp} satisfies WorkDoc);
  });
  return {updatedAt: stamp};
}
const workPath = (task: Row<TaskDoc>, studentId: string, imageId: string) => `coloring-works/${task.ownerUid}/${task.id}/${studentId}/${imageId}.jpg`;
async function finishWork(ctx: Context, taskId: string, input: Data) {
  const task = await pupilTask(ctx, taskId), ref = works().doc(workKey(task.id, ctx.studentId!)), work = (await ref.get()).data() as WorkDoc | undefined;
  if (task.status !== 'open') throw new ApiError(409, '선생님이 이 컬러링을 마쳤어요. 더 낼 수 없어요.', 'CLOSED');
  if (!work) throw new ApiError(409, '그림을 먼저 저장해 주세요.', 'NOT_SAVED');
  const size = sizeInput(input.size, MAX_WORK);
  if (!input.imageId) {const imageId = randomUUID().slice(0, 12); return {imageId, uploadUrl: await signedUpload(workPath(task, ctx.studentId!, imageId), size)};}
  const imageId = id(input.imageId, '그림'), path = workPath(task, ctx.studentId!, imageId), small = await workThumb(await uploaded(path, size), task.shape).catch(() => null);
  if (!small) throw new ApiError(400, '그림을 읽지 못했어요. 다시 눌러 주세요.', 'IMAGE_INVALID');
  const thumb = path.replace(/\.jpg$/, '-s.webp'), stamp = now();
  await bucket().file(thumb).save(small, {resumable: false, contentType: 'image/webp', metadata: {contentType: 'image/webp', cacheControl: 'private,max-age=31536000,immutable'}});
  await ref.update({status: 'done', image: path, thumb, imageId, doneAt: stamp, updatedAt: stamp});
  return {done: true, updatedAt: stamp, thumb: await stableReadUrl(thumb)};
}

/** 저장소 주소로 바로 받지 못할 때(막힌 학교 인터넷, 내 컴퓨터에서 시험할 때) 대신 건네준다. */
async function passFile(source: {bookId?: string | null; files: Files | null}, kind: string) {
  if (kind !== 'line' && kind !== 'map' && kind !== 'small') throw gone('파일을');
  const path = source.bookId ? bookPath(source.bookId, kind as FileKind) : source.files?.[kind as FileKind];
  if (!path) throw gone('파일을');
  const [bytes] = await bucket().file(path).download();
  return new NextResponse(Uint8Array.from(bytes), {headers: {'Content-Type': kind === 'map' ? 'application/octet-stream' : 'image/webp', 'Cache-Control': 'private, max-age=86400'}});
}
/** 진열장에 한 줄로: 지금 몇 명이 칠하고 있는지. */
async function statusNote(uid: string) {
  const open = (await tasks().where('ownerUid', '==', uid).get()).docs.map(doc => row<TaskDoc>(doc)).filter(task => !task.deletedAt && task.status === 'open').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!open) return '';
  const all = await worksOf(open.id), done = all.filter(work => work.status === 'done').length;
  return done ? `${done}명이 다 칠했어요` : all.length ? `${all.length}명이 칠하고 있어요` : '';
}

/**
 * 선생님: GET status | home?classId | sheets/:id | tasks/:id | tasks/:id/places | (sheets|tasks)/:id/file/:kind
 *        POST sheets | sheets/attachment | sheets/:id/draw | tasks | tasks/:id/hang | tasks/:id/board | grant   PATCH·DELETE sheets/:id, tasks/:id
 * 학생: GET status | student | student/:task | student/:task/file/:kind   PUT student/:task   POST student/:task/done
 */
export async function handleColoring(request: Request, segments: string[]) {
  try {
    const method = request.method, [head, key, action, target] = segments;
    if (method !== 'GET') assertOrigin(request);
    const ctx = await getContext(request);
    if (ctx.role === 'student') {
      if (head === 'status' && method === 'GET') return json({available: (await openTasks(ctx)).length > 0});
      if (head !== 'student') throw gone('페이지를');
      if (!key && method === 'GET') return json(await pupilHome(ctx));
      if (key && !action && method === 'GET') return json(await pupilDesk(ctx, key));
      if (key && !action && method === 'PUT') return json(await saveWork(ctx, key, await body(request)));
      if (key && action === 'done' && method === 'POST') return json(await finishWork(ctx, key, await body(request)));
      if (key && action === 'file' && target && method === 'GET') return await passFile(await pupilTask(ctx, key), target);
      throw gone('페이지를');
    }
    if (head === 'status' && method === 'GET') return json({available: coloringOpen(), note: coloringOpen() ? await statusNote(ctx.uid).catch(() => '') : ''});
    if (!coloringOpen()) throw new ApiError(403, '컬러링을 잠시 닫아 두었어요.', 'COLORING_CLOSED');
    if (head === 'home' && method === 'GET') {
      const classId = new URL(request.url).searchParams.get('classId'), [list, quota, cls] = await Promise.all([sheetList(ctx.uid), quotaFor(ctx.uid), classId ? classTasks(ctx.uid, classId) : null]);
      return json({sheets: await Promise.all(list.map(sheetView)), quota, ai: aiReady(), admin: isAdmin(ctx.role), ...(cls ?? {})});
    }
    if (head === 'grant' && method === 'POST') return json(await grant(ctx, await body(request)));
    if (head === 'book' && key && action && method === 'GET') return await passFile({bookId: bookPage(key)?.id ?? null, files: null}, action);
    if (head === 'sheets') {
      if (!key && method === 'POST') return json(await createSheet(ctx, await body(request)), 201);
      if (key === 'attachment' && !action && method === 'POST') {const made = await sheetFromAttachment(ctx, await body(request)); after(made.run); return json({id: made.id, drawing: true}, 202);}
      if (key && !action && method === 'GET') return json({sheet: await sheetView(await ownedSheet(ctx.uid, key)), quota: await quotaFor(ctx.uid), ai: aiReady()});
      if (key && action === 'draw' && method === 'POST') {const {run} = await startDraw(ctx.uid, key, await body(request)); after(run); return json({drawing: true}, 202);}
      if (key && action === 'file' && target && method === 'GET') return await passFile(await ownedSheet(ctx.uid, key), target);
      if (key && !action && method === 'PATCH') {const sheet = await ownedSheet(ctx.uid, key), title = titleInput((await body(request)).title); await sheets().doc(sheet.id).update({title, updatedAt: now()}); return json({title});}
      if (key && !action && method === 'DELETE') {const sheet = await ownedSheet(ctx.uid, key); await sheets().doc(sheet.id).update({deletedAt: now(), updatedAt: now()}); return json({deleted: true});}
    }
    if (head === 'tasks') {
      if (!key && method === 'POST') return json(await createTask(ctx.uid, await body(request)), 201);
      if (key && !action && method === 'GET') return json(await taskDetail(ctx.uid, key));
      if (key && !action && method === 'PATCH') return json(await patchTask(ctx.uid, key, await body(request)));
      if (key && !action && method === 'DELETE') {const task = await ownedTask(ctx.uid, key); await tasks().doc(task.id).update({deletedAt: now(), updatedAt: now()}); return json({deleted: true});}
      if (key && action === 'places' && method === 'GET') return json(await places(ctx.uid, key));
      if (key && action === 'hang' && method === 'POST') return json(await hangWorks(ctx, key, await body(request)));
      if (key && action === 'board' && method === 'POST') return json(await shareToBoard(ctx, key, await body(request)));
    }
    throw gone('페이지를');
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
    if (error instanceof ColoringError) return json({error: error.message, code: 'INVALID_REQUEST'}, 400);
    console.error('Coloring failed', (error as {code?: string}).code || (error as Error).message);
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
export const bookCatalog = () => BOOKS.map(book => ({name: book.name, pages: book.pages.map(page => ({id: page.id, title: page.title, cells: page.cells}))}));
