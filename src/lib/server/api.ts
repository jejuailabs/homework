import 'server-only';
import {markForTidying, markHomeworkUploadsSubmitted, prepareHomeworkUpload, verifiedHomeworkUploads} from './homework-uploads';
import {deleteSubmission, editSubmission, restoreSubmission, submissionFingerprint, submissionTrashRef} from './submission-edits';
import {cleanSubmissionTitle, restorableSubmission, workTitle} from '../submission-edit';
import {stableReadUrl} from './signed-urls';
import {canMarkVideoStorageTest} from '../video-storage';
import {downloadDisposition, extensionOf, friendlyFileName} from '../file-naming';
import {assertTeacherStorage} from './teacher-storage';
import {createVideoSubmission,studentVideoJobs,videoConfig} from './video-submissions';
import { createHash, randomUUID } from 'node:crypto';
import { NextResponse, after } from 'next/server';
import { AggregateField, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { assignmentSubmissionType } from '../assignment-submission';
import { auth, db } from './admin';
import { getAiOperations } from './ai';
import { assertOrigin, contextForUid, cookieName, viewAsCookie, forgetContext, getContext, requireStudent, requireTeacher, type Context } from './auth';
import { ApiError, batchReviewItems, canDisableUser, canManageClass, homeworkThumbnailSize, characters, id, isAdmin, nextReview, requiredSubmissionType, submissionContentPolicy, text, uploadPolicy } from './policy';
import {awardHomeworkPoints} from './points';
import {pointBalance, pointSettings, wardrobeOutfit} from './points-policy';
import {normalizeStudentCode, validStudentCode} from '../student-entry-code';
import {StudentCodeCollision, withStudentCodes} from './student-codes';
import {openStudentCode, recoverNumericStudentCodes, sealStudentCode, studentCodeBinding} from './student-code-vault';
import {validYoutubeIds} from '../youtube-links';
import {bindAssignmentMaterials, signedAssignmentMaterials} from './assignment-materials';
import {directoryFields} from '../admin-directory-fields';
import {handleAdminDirectory} from './admin-directory';
import {handleAdminConsole} from './admin-console';
import {companionProfile} from '@/modules/my-space/profile';
import {ownedItems, roomCompanionAppearance} from '@/modules/my-space/policy';
import {personalExhibition} from '@/modules/personal-exhibition/identity';
import {assignmentVisibility, assertAssignmentVisible} from './assignment-visibility-policy';
import {logServerFailure} from '@/modules/failure-log/server';
import {normalizeCode} from '@/modules/failure-log/policy';
import {catchUp, queueTidy, runTidyJob} from '@/modules/photo-tidy/jobs';
import {teacherPhoto} from '@/modules/photo-tidy/homework';
import {tidyingLate, tidyingNow} from '@/modules/photo-tidy/policy';
import {createLinkedRooms, homeworkExhibitionRoom, linkExhibition, resyncHomeworkRooms, setSyncedWithdrawn, syncSubmission} from './homework-sync';
import {studentNews, studentSeen} from './student-news';
import {newAssignmentIds} from '../student-news';
import {editedHomeworkSync, homeworkSyncTargets, submissionTypeChange} from './homework-sync-policy';

type Data = Record<string, any>;
const now = () => new Date().toISOString();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const mapped = (snap: FirebaseFirestore.DocumentSnapshot) => ({ id: snap.id, ...snap.data() }) as Data;
const mappedAssignment = (snap: FirebaseFirestore.DocumentSnapshot) => ({ ...mapped(snap), submissionType: assignmentSubmissionType(snap.data()?.submissionType), ...assignmentVisibility(snap.data()) }) as Data;
const sorted = (items: Data[]) => items.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
async function body(request: Request): Promise<Data> {
  const value = await request.json().catch(() => { throw new ApiError(400, '입력 내용을 다시 확인해 주세요.'); });
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, '입력 내용을 다시 확인해 주세요.');
  return value;
}
function json(value: unknown, status = 200) { return NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } }); }
async function managedClass(ctx: Context, classId: string) {
  const doc = await db().doc(`classes/${id(classId)}`).get();
  if (!doc.exists) throw new ApiError(404, '학급을 찾을 수 없어요.', 'NOT_FOUND');
  if (!canManageClass(ctx.role, ctx.uid, doc.data()?.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
  return mapped(doc);
}
async function assignmentForStudent(ctx: Context, assignmentId: string) {
  const doc = await db().doc(`assignments/${id(assignmentId)}`).get();
  const value = doc.data();
  if (!doc.exists || value?.classId !== ctx.classId || !value?.targetStudentIds?.includes(ctx.studentId)) throw new ApiError(404, '배부된 과제를 찾을 수 없어요.', 'NOT_FOUND');
  assertAssignmentVisible(value);
  return mappedAssignment(doc);
}
async function studentProfile(ctx: Context) {
  const [student, cls, room] = await Promise.all([db().doc(`classes/${ctx.classId}/students/${ctx.studentId}`).get(), db().doc(`classes/${ctx.classId}`).get(), process.env.MY_SPACE_DISABLED==='true'?Promise.resolve(null):db().doc(`classes/${ctx.classId}/students/${ctx.studentId}/mySpace/room`).get()]);
  const data = student.data()!;
  return { id: student.id, name: data.name, number: data.number, classId: ctx.classId, className: cls.data()?.name ?? '', character: data.character ?? 'cat', xp: data.xp ?? 0, points: pointBalance(data.points), pointSettings: pointSettings(cls.data()?.pointSettings), wardrobeOutfit: wardrobeOutfit(data.wardrobeOutfit, data.wardrobeOwned),mySpaceEnabled:process.env.MY_SPACE_DISABLED!=='true',readingLogEnabled:cls.data()?.readingLog?.enabled===true,spaceCompanion:companionProfile(data,room?.data()) };
}
function publicStudent(doc: FirebaseFirestore.DocumentSnapshot) {
  const value = doc.data()!;
  return { id: doc.id, number: value.number, name: value.name, character: value.character ?? 'cat', xp: value.xp ?? 0, points: pointBalance(value.points), wardrobeOutfit: wardrobeOutfit(value.wardrobeOutfit, value.wardrobeOwned), disabled: !!value.disabled };
}
async function withFileUrls(submission: Data, title?: unknown): Promise<Data> {
  // Files the teacher cleared are never signed again; restoring removes the marker.
  if (submission.filesRemoved) {
    const {filesRemoved, ...rest} = submission;
    return {...rest, uploads: (submission.uploads ?? []).map(({path: _path, thumbnailPath: _thumb, tidy: _tidy, tidying: _tidying, photoAt: _photoAt, ...upload}: Data) => ({...upload, removed: true, purgeAt: filesRemoved.purgeAt ?? null}))};
  }
  const uploads = await Promise.all((submission.uploads ?? []).map(async ({tidy, tidying, photoAt: _photoAt, ...upload}: Data, index: number) => {
    // Saved as 이름_숙제제목(10자); the stored original name stays unchanged.
    const url = await stableReadUrl(upload.path, {responseDisposition: downloadDisposition(friendlyFileName(submission.studentName, workTitle(submission, title), extensionOf(upload.fileName, upload.contentType), index + 1, '숙제'))});
    const thumbnailUrl=upload.thumbnailPath?await stableReadUrl(upload.thumbnailPath):undefined;
    return { ...upload, url, ...(thumbnailUrl?{thumbnailUrl}:{}), ...(tidy&&!tidy.off?{tidied:true}:{}), ...(tidying&&tidyingNow(submission.editedAt??submission.submittedAt)?{tidying:true}:{}) };
  }));
  return { ...submission, uploads };
}
async function audit(ctx: Context, action: string, target?: string, details?: Data) {
  await db().collection('adminAudit').add({ actorUid: ctx.uid, action, target: target ?? null, details: details ?? {}, kind:'change',outcome:'success',createdAt: now() });
}
async function adminContext(request: Request) {
  const ctx = await getContext(request);
  if (!isAdmin(ctx.role)) throw new ApiError(403, '운영자만 사용할 수 있어요.', 'FORBIDDEN');
  return ctx;
}
function failedCodeRef(request: Request) {
  const address = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local';
  const ip = address.split(',')[0].trim();
  const window = Math.floor(Date.now() / 600_000);
  return db().doc(`rateLimits/${hash(`student-code-failed:${ip}:${window}`)}`);
}
async function invalidStudentCode(request: Request): Promise<never> {
  await db().runTransaction(async tx => {
    const ref = failedCodeRef(request), previous = await tx.get(ref);
    const count = previous.data()?.count ?? 0;
    if (count >= 30) throw new ApiError(429, '잠시 기다린 뒤 다시 입력해 주세요.', 'RATE_LIMITED');
    tx.set(ref, {count: count + 1, expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000)});
  });
  throw new ApiError(401, '학생 코드를 확인해 주세요.', 'INVALID_CODE');
}
async function rateLimit(request: Request, code: string) {
  const address = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local';
  const window = Math.floor(Date.now() / 600_000);
  const ip = address.split(',')[0];
  // A whole school can share one public IP. Restrict repeated code attempts
  // without blocking a class's normal simultaneous sign-in.
  const limits = [
    { ref: db().doc(`rateLimits/${hash(`student-code-ip:${ip}:${window}`)}`), max: 2000 },
    { ref: db().doc(`rateLimits/${hash(`student-code-attempt:${ip}:${code}:${window}`)}`), max: 20 },
  ];
  await db().runTransaction(async tx => {
    const failures = await tx.get(failedCodeRef(request));
    if ((failures.data()?.count ?? 0) >= 30) throw new ApiError(429, '잠시 기다린 뒤 다시 입력해 주세요.', 'RATE_LIMITED');
    const snapshots = await Promise.all(limits.map(limit => tx.get(limit.ref)));
    if (snapshots.some((snapshot, index) => (snapshot.data()?.count ?? 0) >= limits[index].max)) throw new ApiError(429, '잠시 기다린 뒤 다시 입력해 주세요.', 'RATE_LIMITED');
    snapshots.forEach((snapshot, index) => tx.set(limits[index].ref, { count: (snapshot.data()?.count ?? 0) + 1, expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000) }));
  });
}

async function session(request: Request) {
  if (request.method === 'DELETE') {
    const response = json({ ok: true });
    response.cookies.set(cookieName, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
    response.cookies.set(viewAsCookie, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
    return response;
  }
  const input = await body(request);
  const token = text(input.idToken, '로그인 정보', 16000);
  const decoded = await auth().verifyIdToken(token, true).catch((error: { code?: string; message?: string }) => {
    // Classify the failure without logging token content or SDK payloads.
    const reason = ['eacces', 'enotfound', 'econnrefused', 'fetching public keys', 'aud', 'iss', 'kid', 'sub', 'algorithm', 'decode', 'signature'].find(part => error.message?.toLowerCase().includes(part)) ?? 'other';
    console.error('ID token verification failed', error.code ?? 'UNKNOWN', reason);
    throw new ApiError(401, 'Google 또는 학생 코드로 다시 로그인해 주세요.', 'UNAUTHENTICATED');
  });
  if (Date.now() / 1000 - decoded.auth_time > 300) throw new ApiError(401, '안전을 위해 다시 로그인해 주세요.', 'RECENT_LOGIN_REQUIRED');
  const ctx = await contextForUid(decoded.uid, decoded.authVersion);
  // Students stay signed in on their device for the Firebase maximum (14 days); a code reset still ends it at once.
  const expiresIn = ctx.role === 'student' ? 14 * 86_400_000 : 5 * 86_400_000;
  const value = await auth().createSessionCookie(token, { expiresIn });
  if (ctx.role !== 'student') await db().runTransaction(async tx => {
    const userRef=db().doc(`users/${ctx.uid}`),current=await tx.get(userRef);
    if(current.data()?.disabled)throw new ApiError(403,'이 계정은 이용이 중지되어 있어요.','ACCOUNT_DISABLED');
    tx.set(userRef,{uid:ctx.uid,email:ctx.email,displayName:ctx.displayName,role:'teacher',...(typeof current.data()?.disabled==='boolean'?{}:{disabled:false}),...directoryFields({role:'teacher',displayName:ctx.displayName,email:ctx.email}),lastLoginAt:now()},{merge:true});
  });
  const response = json(ctx);
  response.cookies.set(cookieName, value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: expiresIn / 1000 });
  response.cookies.set(viewAsCookie, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
  return response;
}
async function classes(request: Request) {
  const ctx = await requireTeacher(request);
  if (request.method === 'GET') {
    const query = db().collection('classes').where('ownerUid', '==', ctx.uid);
    return json({ classes: sorted((await query.get()).docs.map(mapped)) });
  }
  const input = await body(request);
  const value = { adminStatus:'active', name: text(input.name, '학급 이름', 80), grade: text(String(input.grade ?? ''), '학년', 20, true), year: Number(input.year ?? new Date().getFullYear()), ownerUid: ctx.uid, studentCount: 0, createdAt: now() };
  if (!Number.isInteger(value.year) || value.year < 2020 || value.year > 2100) throw new ApiError(400, '학년도를 확인해 주세요.');
  const ref = await db().collection('classes').add(value);
  return json({ class: { id: ref.id, ...value } }, 201);
}
async function students(request: Request, classId: string) {
  const ctx = await requireTeacher(request);
  await managedClass(ctx, classId);
  const collection = db().collection(`classes/${classId}/students`);
  if (request.method === 'GET') {
    const roster = (await collection.get()).docs;
    if (new URL(request.url).searchParams.get('includeCodes') === '1') {
      const codes = await currentStudentCodes(ctx, classId, roster);
      return json({students: roster.map(doc => ({...publicStudent(doc), ...codes.get(doc.id)})).sort((a, b) => a.number - b.number)});
    }
    return json({students: roster.map(publicStudent).sort((a, b) => a.number - b.number)});
  }
  const input = await body(request);
  if (!Array.isArray(input.students) || input.students.length < 1 || input.students.length > 100) throw new ApiError(400, '학생은 한 번에 1~100명 추가할 수 있어요.');
  const rows = input.students.map((row: Data) => ({ number: Number(row.number), name: text(row.name, '학생 이름', 50) }));
  if (rows.some(row => !Number.isInteger(row.number) || row.number < 1 || row.number > 999) || new Set(rows.map(row => row.number)).size !== rows.length) throw new ApiError(400, '출석번호는 중복 없이 1~999로 입력해 주세요.');
  const results = rows.map(row => {
    const studentId = randomUUID();
    return { ...row, id: studentId, authUid: `student_${studentId}` };
  });
  // The transaction serializes roster additions to keep student numbers unique.
  const issued = await withStudentCodes(results.length, async codes => {
    const issued = results.map((row, index) => ({...row, accessCode: codes[index]}));
    await db().runTransaction(async tx => {
    const classRef = db().doc(`classes/${classId}`);
    const classDoc = await tx.get(classRef);
    if (!classDoc.exists || !canManageClass(ctx.role, ctx.uid, classDoc.data()?.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
    const existing = await tx.get(collection);
    const reserved = await tx.getAll(...codes.map(code => db().doc(`studentCodes/${hash(code)}`)));
    if (reserved.some(doc => doc.exists)) throw new StudentCodeCollision();
    const numbers = new Set(existing.docs.map(doc => doc.data().number));
    if (rows.some(row => numbers.has(row.number))) throw new ApiError(409, '이미 사용 중인 출석번호가 있어요.', 'DUPLICATE_NUMBER');
    if (existing.size + results.length > 300) throw new ApiError(400, '한 학급은 최대 300명까지 추가할 수 있어요.');
    for (const row of issued) {
      const { accessCode, ...record } = row;
      tx.create(collection.doc(row.id), { ...record, classId, character: 'cat', xp: 0, personalExhibition: personalExhibition(now()), createdAt: now() });
      tx.create(db().doc(`studentCodes/${hash(accessCode)}`), { classId, studentId: row.id, authUid: row.authUid, authVersion: 0, active: true, createdAt: now(), codeFormat: 'numeric6', encryptedCode: sealStudentCode(accessCode, studentCodeBinding(classId, row.id, hash(accessCode))) });
      tx.create(db().doc(`users/${row.authUid}`), { uid: row.authUid, displayName: row.name, role: 'student', ...directoryFields({role:'student',displayName:row.name},{ownerUid:classDoc.data()!.ownerUid,name:row.name,number:row.number}), classId, directoryYear:classDoc.data()!.year, studentId: row.id, authVersion: 0, disabled: false, createdAt: now() });
    }
    tx.update(classRef, { studentCount: (classDoc.data()?.studentCount ?? existing.size) + results.length });
  });
    return issued;
  });
  return json({ students: issued.map(({ authUid: _authUid, ...entry }) => entry) }, 201);
}
async function currentStudentCodes(ctx: Context, classId: string, roster: FirebaseFirestore.QueryDocumentSnapshot[]) {
  // Ordinary roster APIs stay free of login secrets; only the explicit owner view calls this.
  const records = await db().collection('studentCodes').where('classId', '==', classId).where('active', '==', true).get();
  const pupils = new Map(roster.map(doc => [doc.id, doc.data()]));
  const active = records.docs.filter(doc => {
    const data = doc.data(), pupil = pupils.get(data.studentId);
    return pupil && pupil.authUid === data.authUid;
  });
  const revealed = new Map<string, string>();
  for (const doc of active) {
    const value = doc.data(), code = openStudentCode(value.encryptedCode, studentCodeBinding(classId, value.studentId, doc.id));
    if (code && hash(code) === doc.id) revealed.set(doc.id, code);
  }
  const unknown = active.filter(doc => !revealed.has(doc.id) && doc.data().codeFormat !== 'legacy12');
  const recovered = await recoverNumericStudentCodes(unknown.map(doc => doc.id));
  recovered.forEach((code, key) => revealed.set(key, code));
  const upgrades = new Map(unknown.map(doc => {
    const code = recovered.get(doc.id);
    return [doc.id, code ? {codeFormat: 'numeric6', encryptedCode: sealStudentCode(code, studentCodeBinding(classId, doc.data().studentId, doc.id))} : {codeFormat: 'legacy12'}];
  }));
  return db().runTransaction(async tx => {
    const cls = await tx.get(db().doc(`classes/${classId}`));
    if (!cls.exists || !canManageClass(ctx.role, ctx.uid, cls.data()?.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
    const fresh = active.length ? await tx.getAll(...active.map(doc => doc.ref)) : [];
    const result = new Map<string, {accessCode: string; codeStatus: 'available' | 'legacy-unavailable' | 'missing'}>(roster.map(doc => [doc.id, {accessCode: '', codeStatus: 'missing'}]));
    const valid = new Set<string>();
    for (const doc of fresh) {
      const value = doc.data();
      if (!value?.active || value.classId !== classId || pupils.get(value.studentId)?.authUid !== value.authUid) continue;
      valid.add(doc.id);
      const code = revealed.get(doc.id) ?? '';
      result.set(value.studentId, {accessCode: code, codeStatus: code ? 'available' : 'legacy-unavailable'});
    }
    for (const doc of fresh) if (valid.has(doc.id) && upgrades.has(doc.id)) tx.update(doc.ref, upgrades.get(doc.id)!);
    return result;
  });
}
async function studentCode(request: Request) {
  const input = await body(request);
  const code = normalizeStudentCode(text(input.code, '학생 코드', 100));
  if (!validStudentCode(code)) throw new ApiError(401, '학생 코드를 확인해 주세요.', 'INVALID_CODE');
  await rateLimit(request, code);
  const doc = await db().doc(`studentCodes/${hash(code)}`).get();
  const value = doc.data();
  if (!value?.active) return invalidStudentCode(request);
  const [student, profile] = await Promise.all([db().doc(`classes/${value.classId}/students/${value.studentId}`).get(), db().doc(`users/${value.authUid}`).get()]);
  if (!student.exists || !profile.exists || student.data()?.disabled || profile.data()?.disabled || (value.authVersion ?? 0) !== (profile.data()?.authVersion ?? 0)) return invalidStudentCode(request);
  try { await auth().getUser(value.authUid); }
  catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
    await auth().createUser({ uid: value.authUid, displayName: student.data()?.name }).catch(error => { if (error.code !== 'auth/uid-already-exists') throw error; });
  }
  const record = await auth().getUser(value.authUid);
  if (record.disabled) return invalidStudentCode(request);
  const customToken = await auth().createCustomToken(value.authUid, { role: 'student', classId: value.classId, studentId: value.studentId, authVersion: profile.data()?.authVersion ?? 0 });
  return json({ customToken });
}
async function assignments(request: Request) {
  const ctx = await requireTeacher(request);
  if (request.method === 'GET') {
    const classId = new URL(request.url).searchParams.get('classId');
    if (classId) await managedClass(ctx, classId);
    const collection = db().collection('assignments');
    const query = classId ? collection.where('classId', '==', classId) : collection.where('ownerUid', '==', ctx.uid);
    const summary = new URL(request.url).searchParams.get('summary') === '1';
    const list = summary ? query.select('classId', 'title', 'submissionType', 'dueAt', 'targetCount', 'submittedCount', 'reviewedCount', 'createdAt', 'visibility', 'visibilityVersion', 'hiddenAt', 'hiddenBy') : query;
    // Include the complete class history: archived records must never displace current work.
    return json({ assignments: sorted((await list.get()).docs.map(mappedAssignment)) });
  }
  return json({ assignment: await createAssignment(ctx, await body(request)) }, 201);
}
const youtubeInput = (value: unknown) => {if (!validYoutubeIds(value)) throw new ApiError(400, '유튜브 영상 주소를 확인해 주세요. 5개까지 넣을 수 있어요.', 'YOUTUBE_INVALID'); return value;};
/** Opens a homework room for a whole class. The homework screen and Berry's create_assignment both come through here. */
export async function createAssignment(ctx: Context, input: Data) {
  const submissionType = requiredSubmissionType(input.submissionType);
  const classId = id(input.classId);
  const cls = await managedClass(ctx, classId);
  const roster = await db().collection(`classes/${classId}/students`).get();
  const targetStudentIds = roster.docs.filter(doc => !doc.data().disabled).map(doc => doc.id);
  if (!targetStudentIds.length) throw new ApiError(400, '학생을 먼저 추가해 주세요.');
  const dueAt = input.dueAt ? new Date(input.dueAt).toISOString() : null;
  const {room} = homeworkSyncTargets(input.sync, submissionType);
  if (room && room !== 'new') await homeworkExhibitionRoom(room, classId, cls.ownerUid);
  const value = { ...(input.videoStorageTest === true && canMarkVideoStorageTest(ctx.role, submissionType) ? {videoStorageTest: true} : {}), classId, className: cls.name, ownerUid: cls.ownerUid, title: text(input.title, '과제 제목', 120), description: text(input.description, '과제 설명', 5000, true), youtubeIds: youtubeInput(input.youtubeIds ?? []), submissionType, dueAt, targetStudentIds, targetCount: targetStudentIds.length, submittedCount: 0, reviewedCount: 0, createdAt: now(), ...assignmentVisibility() };
  const ref = db().collection('assignments').doc();
  let sync = {exhibitionId: null as string | null, boardId: null as string | null};
  const materials = await db().runTransaction(async tx => {
    const materials = await bindAssignmentMaterials(tx, ctx, classId, ref.id, input.materialIds ?? []);
    // Optional linked exhibition / board, created in the same transaction so a homework room never half-exists.
    sync = createLinkedRooms(tx, {assignmentId: ref.id, title: value.title, description: value.description, submissionType, classId, cls, ownerUid: cls.ownerUid, sync: input.sync});
    tx.create(ref, {...value, materials, sync}); return materials;
  });
  return { id: ref.id, ...value, sync, materials: await signedAssignmentMaterials(materials) };
}
async function assignmentDetail(request: Request, assignmentId: string) {
  const ctx = await requireTeacher(request);
  const snap = await db().doc(`assignments/${id(assignmentId)}`).get();
  if (!snap.exists) throw new ApiError(404, '과제를 찾을 수 없어요.', 'NOT_FOUND');
  const assignment = mappedAssignment(snap);
  const cls = await managedClass(ctx, assignment.classId);
  if (request.method === 'PATCH') {
    assertAssignmentVisible(assignment);
    const input = await body(request);
    const changes = {title: text(input.title, '과제 제목', 120), description: text(input.description, '과제 설명', 5000, true), ...(input.youtubeIds === undefined ? {} : {youtubeIds: youtubeInput(input.youtubeIds)}), dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : null};
    // The type may change while nobody has handed in. Rooms already linked must still fit the new type.
    const submissionType = submissionTypeChange(assignment.submissionType, input.submissionType, false) ?? assignment.submissionType, typeChanged = submissionType !== assignment.submissionType;
    const targets = input.sync === undefined ? null : homeworkSyncTargets(input.sync, submissionType);
    if (typeChanged && !targets) homeworkSyncTargets({exhibition: !!assignment.sync?.exhibitionId, board: !!assignment.sync?.boardId}, submissionType);
    // The room it already has is left unchecked: that one may have been deleted since.
    if (targets?.room && targets.room !== 'new' && targets.room !== (assignment.sync?.exhibitionId ?? assignment.syncPaused?.exhibitionId)) await homeworkExhibitionRoom(targets.room, assignment.classId, cls.ownerUid);
    let roomAdded = false, sync = assignment.sync;
    const materials = await db().runTransaction(async tx => {
      const fresh = await tx.get(snap.ref); if (!fresh.exists) throw new ApiError(404, '과제를 찾을 수 없어요.');
      assertAssignmentVisible(fresh.data());
      if (typeChanged) {
        const sent = await Promise.all(['submissions', 'submissionTrash', 'videoSubmissionSlots'].map(name => tx.get(db().collection(name).where('assignmentId', '==', assignmentId).limit(1))));
        submissionTypeChange(fresh.data()?.submissionType, submissionType, sent.some(found => !found.empty));
      }
      const materials = await bindAssignmentMaterials(tx, ctx, assignment.classId, assignmentId, input.materialIds ?? (fresh.data()?.materials ?? []).map((material: Data) => material.id), fresh.data()?.materials ?? []);
      const rooms = targets ? editedHomeworkSync(fresh.data()?.sync, fresh.data()?.syncPaused, targets) : null;
      if (rooms) {
        const made = createLinkedRooms(tx, {assignmentId, title: changes.title, description: changes.description, submissionType, classId: assignment.classId, cls, ownerUid: cls.ownerUid, sync: {...rooms.create, theme: targets?.theme}});
        if (rooms.link) linkExhibition(tx, rooms.link, assignmentId);
        sync = {exhibitionId: rooms.sync.exhibitionId ?? made.exhibitionId, boardId: rooms.sync.boardId ?? made.boardId};
        roomAdded = rooms.added;
      }
      tx.update(snap.ref, {...changes, ...(typeChanged ? {submissionType} : {}), materials, ...(rooms ? {sync, syncPaused: rooms.paused, ...(rooms.left ? {pastExhibitionIds: FieldValue.arrayUnion(rooms.left)} : {})} : {}), updatedAt: now()}); return materials;
    });
    if (roomAdded) after(() => resyncHomeworkRooms(assignmentId));
    return json({assignment: {...assignment, ...changes, submissionType, sync, materials: await signedAssignmentMaterials(materials)}});
  }
  const [roster, submissions] = await Promise.all([db().collection(`classes/${assignment.classId}/students`).get(), db().collection('submissions').where('assignmentId', '==', assignmentId).get()]);
  const targets = roster.docs.filter(doc => assignment.targetStudentIds.includes(doc.id));
  // Show each student's My Space friend and clothes, matching what they see at home.
  const rooms = process.env.MY_SPACE_DISABLED === 'true' || !targets.length ? [] : await db().getAll(...targets.map(doc => doc.ref.collection('mySpace').doc('room')));
  if (submissions.docs.some(doc => doc.data().uploads?.some((upload: Data) => upload.tidying) && tidyingLate(doc.data().editedAt ?? doc.data().submittedAt))) after(catchUp);
  const students = targets.map((doc, index) => ({...publicStudent(doc), spaceCompanion: rooms.length ? companionProfile(doc.data(), rooms[index].data()) : null}));
  return json({ assignment: {...assignment, materials: await signedAssignmentMaterials(assignment.materials)}, students: students.sort((a, b) => a.number - b.number), submissions: await Promise.all(submissions.docs.map(doc => withFileUrls(mapped(doc), assignment.title))) });
}
async function home(request: Request) {
  const ctx = await requireStudent(request);
  // News is a nicety: a failed read only hides the NEW marks, never the homework.
  const news = studentNews(ctx).catch(() => null);
  const [profile, metadata] = await Promise.all([studentProfile(ctx), db().collection('assignments').where('classId', '==', ctx.classId).select('visibility', 'targetStudentIds').get()]);
  const visibleRefs = metadata.docs.filter(task => assignmentVisibility(task.data()).visibility === 'visible' && task.data().targetStudentIds?.includes(ctx.studentId)).map(task => task.ref);
  const tasks: FirebaseFirestore.DocumentSnapshot[] = [];
  // Fetch bodies only for currently visible work, in bounded batches with no history cutoff.
  for (let offset = 0; offset < visibleRefs.length; offset += 100) tasks.push(...await db().getAll(...visibleRefs.slice(offset, offset + 100)));
  const visible = sorted(tasks.filter(task => task.exists).map(mappedAssignment).filter(task => task.visibility === 'visible' && task.classId === ctx.classId && task.targetStudentIds?.includes(ctx.studentId)));
  const submitted: FirebaseFirestore.DocumentSnapshot[] = [];
  for (let offset = 0; offset < visible.length; offset += 100) submitted.push(...await db().getAll(...visible.slice(offset, offset + 100).map(task => db().doc(`submissions/${task.id}_${ctx.studentId}`))));
  const byAssignment = new Map(submitted.filter(doc => doc.exists && doc.data()?.classId === ctx.classId && doc.data()?.studentId === ctx.studentId).map(doc => [doc.data()!.assignmentId, mapped(doc)]));
  const jobs=new Map((await studentVideoJobs(ctx, new Set(visible.map(task => task.id)))).map(job=>[job.assignmentId,job]));
  // Only unsubmitted tasks can hold a deleted submission.
  const unsent = visible.filter(task => !byAssignment.has(task.id)), deleted = new Map<string, ReturnType<typeof restorableSubmission>>();
  for (let offset = 0; offset < unsent.length; offset += 100) (await db().getAll(...unsent.slice(offset, offset + 100).map(task => submissionTrashRef(task.id, ctx.studentId!)))).forEach(doc => {const view = doc.exists ? restorableSubmission(doc.data()) : null; if (view) deleted.set(doc.data()!.assignmentId, view);});
  const assignments = await Promise.all(visible.map(async task => {
    const submission = byAssignment.get(task.id);
    const { targetStudentIds: _targets, ownerUid: _owner, ...visibleTask } = task;
    return { ...visibleTask, materials: await signedAssignmentMaterials(task.materials), status: submission?.status ?? 'pending', submission: submission ? await withFileUrls(submission, task.title) : null,videoJob:jobs.get(task.id)||null,deletedSubmission:deleted.get(task.id)||null };
  }));
  const seen = await news, fresh = new Set(seen ? newAssignmentIds(visible.map(task => ({id: String(task.id), createdAt: task.createdAt, status: String(byAssignment.get(task.id)?.status ?? 'pending')})), seen.seenAssignments, Date.now()) : []);
  return json({ profile, assignments: assignments.map((task, index) => ({...task, isNew: fresh.has(String(visible[index].id))})), news: {assignments: fresh.size, boards: seen?.newBoardIds.length ?? 0, exhibitions: seen?.newExhibitionIds.length ?? 0}, videoProcessingEnabled:!!await videoConfig() });
}
async function character(request: Request) {
  const ctx = await requireStudent(request);
  const input = await body(request);
  if (!characters.includes(input.character)) throw new ApiError(400, '함께할 친구를 선택해 주세요.');
  await db().runTransaction(async tx => {
    const ref = db().doc(`classes/${ctx.classId}/students/${ctx.studentId}`), space = ref.collection('mySpace').doc('room');
    const [pupil, room] = await Promise.all([tx.get(ref), tx.get(space)]);
    const student = pupil.data();
    if (!pupil.exists || student?.disabled || student?.authUid !== ctx.uid) throw new ApiError(403, '학생 계정을 다시 확인해 주세요.');
    const pet = 'friend-' + input.character;
    tx.update(ref, {
      character: input.character,
      wardrobeOutfit: wardrobeOutfit(student.wardrobeOutfit, student.wardrobeOwned, pet),
    });
    if (room.exists) tx.update(space, {
      ...roomCompanionAppearance(room.data(), ownedItems(student.spaceOwned, student.wardrobeOwned), pet),
      version: (room.data()?.version || 0) + 1,
    });
  });
  return json({ profile: await studentProfile(ctx) });
}
async function initUpload(request: Request) {
  const ctx = await requireStudent(request);
  const input = await body(request);
  const assignmentId = id(input.assignmentId);
  const assignment = await assignmentForStudent(ctx, assignmentId);
  const { contentType, size } = uploadPolicy(input.contentType, input.size, assignment.submissionType);
  const thumbnailSize = homeworkThumbnailSize(contentType, input.thumbnailSize);
  await assertTeacherStorage(assignment.ownerUid, size + (thumbnailSize ?? 0));
  const transfer = await prepareHomeworkUpload(ctx.uid, {studentId: ctx.studentId, classId: ctx.classId, assignmentId, fileName: text(input.fileName, '파일 이름', 255), contentType, size, ...(thumbnailSize ? {thumbnailSize} : {}), requestId: input.requestId}, new URL(request.url).origin);
  return json(transfer, 201);
}
async function finalize(request: Request) {
  const ctx = await requireStudent(request);
  const input = await body(request);
  const assignmentId = id(input.assignmentId);
  const assignment = await assignmentForStudent(ctx, assignmentId);
  const answer = text(input.text, '내용', 10000, true), title = cleanSubmissionTitle(input.title);
  if (!Array.isArray(input.uploadIds) || input.uploadIds.length > 10 || new Set(input.uploadIds).size !== input.uploadIds.length) throw new ApiError(400, '첨부파일은 최대 10개까지 제출할 수 있어요.');
  const uploadIds = input.uploadIds.map((value: unknown) => id(value));
  submissionContentPolicy(assignment.submissionType, answer, uploadIds.length);
  if(assignment.submissionType==='video')return json({processing:true,videoJob:await createVideoSubmission(ctx,assignment,answer,uploadIds,input.videoStorage)},202);
  const fingerprint = submissionFingerprint(answer, uploadIds, title);
  const ref = db().doc(`submissions/${assignmentId}_${ctx.studentId}`), trashRef = submissionTrashRef(assignmentId, ctx.studentId!);
  const previous = await ref.get();
  // A revision is a new attempt even when a student sends the same text.
  // Submitted/done content still returns the existing attempt on retries.
  if (previous.data()?.fingerprint === fingerprint && previous.data()?.status !== 'revision') return json({ submission: await withFileUrls(mapped(previous), assignment.title) });
  const {uploadDocs, uploads} = await verifiedHomeworkUploads(ctx.uid, assignmentId, assignment.submissionType, uploadIds);
  const tidyJob = await markForTidying(assignment.ownerUid, uploads) ? `hw_${randomUUID()}` : null;
  const profile = await studentProfile(ctx);
  const attemptId = randomUUID();
  const result = await db().runTransaction(async tx => {
    const [freshTask, oldDoc, trashed, ...freshUploads] = await Promise.all([tx.get(db().doc(`assignments/${assignmentId}`)), tx.get(ref), tx.get(trashRef), ...uploadDocs.map(doc => tx.get(doc.ref))]);
    if (!freshTask.exists || freshTask.data()?.classId !== ctx.classId || !freshTask.data()?.targetStudentIds?.includes(ctx.studentId)) throw new ApiError(404, '배부된 과제를 찾을 수 없어요.', 'NOT_FOUND');
    assertAssignmentVisible(freshTask.data());
    const old = oldDoc.data();
    if (old?.fingerprint === fingerprint && old?.status !== 'revision') return mapped(oldDoc);
    // Sent work changes through the edit route, which keeps the teacher's check locked.
    if (old && old.status !== 'revision') throw new ApiError(409, '이미 제출한 숙제예요.', 'ALREADY_SUBMITTED');
    if (freshUploads.some(doc => doc.data()?.status !== 'pending')) throw new ApiError(409, '이미 사용된 첨부파일이에요.', 'UPLOAD_USED');
    const submission = { id: ref.id, assignmentId, classId: ctx.classId, studentId: ctx.studentId, studentName: profile.name, text: answer, title, uploads, attemptId, attemptNumber: (old?.attemptNumber ?? trashed.data()?.attemptNumber ?? 0) + 1, status: 'submitted', feedback: '', submittedAt: now(), reviewedAt: null, fingerprint, rewardGranted: !!old?.rewardGranted };
    tx.set(ref, submission);
    tx.create(ref.collection('attempts').doc(attemptId), submission);
    markHomeworkUploadsSubmitted(tx, uploadDocs, uploads, ref.id, assignment.ownerUid);
    if (tidyJob) queueTidy(tx, tidyJob, {kind: 'homework', submissionId: ref.id});
    // A fresh submission replaces whatever was deleted; those files follow the normal trash clean-up.
    if (trashed.exists) tx.delete(trashRef);
    tx.update(db().doc(`assignments/${assignmentId}`), { submittedCount: FieldValue.increment(old ? 0 : 1), reviewedCount: FieldValue.increment(old && old.status !== 'submitted' ? -1 : 0) });
    return submission;
  });
  // Tidying the photos and the linked exhibition / board copies happen after the response; the submission never waits for them.
  afterHandIn(assignment, ctx.studentId!, tidyJob);
  // The student can reopen the result immediately, before the home refresh.
  return json({ submission: await withFileUrls(result, assignment.title) });
}
/** Photos first, so the copies in the linked rooms are made from the tidied ones. Neither step ever throws. */
function afterHandIn(assignment: Data, studentId: string, tidyJob: string | null) {
  const linked = assignment.sync?.exhibitionId || assignment.sync?.boardId;
  if (tidyJob || linked) after(async () => {if (tidyJob) await runTidyJob(tidyJob); if (linked) await syncSubmission(assignment.id, studentId); if (tidyJob) await catchUp();});
}
async function editOwnSubmission(request: Request, assignmentId: string) {
  const ctx = await requireStudent(request), input = await body(request), assignment = await assignmentForStudent(ctx, assignmentId);
  const {submission, tidyJob} = await editSubmission(ctx, assignment as Parameters<typeof editSubmission>[1], input);
  afterHandIn(assignment, ctx.studentId!, tidyJob);
  return json({ submission: await withFileUrls(submission, assignment.title) });
}
async function deleteOwnSubmission(request: Request, assignmentId: string) {
  const ctx = await requireStudent(request), input = await body(request), assignment = await assignmentForStudent(ctx, assignmentId);
  const result = await deleteSubmission(ctx, assignment as Parameters<typeof deleteSubmission>[1], input);
  // Taken out of the rooms right after the response; a teacher's own hide stays untouched.
  if (assignment.sync?.exhibitionId || assignment.sync?.boardId || assignment.syncPaused?.exhibitionId || assignment.syncPaused?.boardId) after(() => setSyncedWithdrawn(assignmentId, ctx.studentId!, true));
  return json(result);
}
async function restoreOwnSubmission(request: Request, assignmentId: string) {
  const ctx = await requireStudent(request), assignment = await assignmentForStudent(ctx, assignmentId);
  const submission = await restoreSubmission(ctx, assignment as Parameters<typeof restoreSubmission>[1]);
  if (assignment.sync?.exhibitionId || assignment.sync?.boardId || assignment.syncPaused?.exhibitionId || assignment.syncPaused?.boardId) after(() => setSyncedWithdrawn(assignmentId, ctx.studentId!, false));
  return json({ submission: await withFileUrls(submission, assignment.title) });
}
async function reviewTask(request: Request, assignmentId: string) {
  const ctx = await requireTeacher(request);
  const task = await db().doc(`assignments/${id(assignmentId)}`).get();
  if (!task.exists) throw new ApiError(404, '과제를 찾을 수 없어요.');
  await managedClass(ctx, task.data()!.classId);
  assertAssignmentVisible(task.data());
  return { ctx, task };
}
/** One student's review in its own transaction, shared by single and batch checks. */
async function reviewSubmission(ctx: Context, task: FirebaseFirestore.DocumentSnapshot, studentId: string, attemptId: unknown, status: unknown, feedback: string) {
  const assignmentId = task.id, ref = db().doc(`submissions/${assignmentId}_${studentId}`);
  return db().runTransaction(async tx => {
    const [freshTask, doc] = await Promise.all([tx.get(task.ref), tx.get(ref)]);
    if (!freshTask.exists) throw new ApiError(404, '과제를 찾을 수 없어요.', 'NOT_FOUND');
    assertAssignmentVisible(freshTask.data());
    if (!doc.exists) throw new ApiError(404, '아직 제출하지 않은 학생이에요.', 'NOT_SUBMITTED');
    const value = doc.data()!;
    if (!attemptId || attemptId !== value.attemptId) throw new ApiError(409, '새 제출물이 있어요. 새로 확인한 뒤 검사해 주세요.', 'STALE_ATTEMPT');
    const decision = nextReview(status, !!value.rewardGranted);
    const pointAward = decision.reward ? await awardHomeworkPoints(tx, {classId: value.classId, studentId, assignmentId, actorUid: ctx.uid}) : value.pointAward;
    const updated = { ...value, status: decision.status, feedback, reviewedAt: now(), reviewerUid: ctx.uid, rewardGranted: !!value.rewardGranted || decision.reward > 0, ...(pointAward ? {pointAward} : {}) };
    tx.update(ref, updated);
    tx.update(ref.collection('attempts').doc(value.attemptId), { status: decision.status, feedback, reviewedAt: updated.reviewedAt, reviewerUid: ctx.uid });
    if (value.status === 'submitted') tx.update(task.ref, { reviewedCount: FieldValue.increment(1) });
    if (decision.reward) tx.update(db().doc(`classes/${value.classId}/students/${studentId}`), { xp: FieldValue.increment(decision.reward) });
    return updated;
  });
}
async function review(request: Request, assignmentId: string) {
  const { ctx, task } = await reviewTask(request, assignmentId);
  const input = await body(request);
  const submission = await reviewSubmission(ctx, task, id(input.studentId), input.attemptId, input.status, text(input.feedback, '피드백', 5000, true));
  return json({ submission });
}
/** One photo of a handed-in work: shown as it was handed in, or tidied. The linked rooms follow after the answer. */
async function reviewPhoto(request: Request, assignmentId: string) {
  const { task } = await reviewTask(request, assignmentId);
  const input = await body(request), studentId = id(input.studentId), ref = db().doc(`submissions/${assignmentId}_${studentId}`);
  await teacherPhoto(ref.id, id(input.uploadId), input.action);
  if (task.data()!.sync?.exhibitionId || task.data()!.sync?.boardId) after(() => syncSubmission(assignmentId, studentId));
  return json({ submission: await withFileUrls(mapped(await ref.get()), task.data()!.title) });
}
async function reviewBatch(request: Request, assignmentId: string) {
  const { ctx, task } = await reviewTask(request, assignmentId);
  const items = batchReviewItems((await body(request)).items);
  const results = [];
  // Sequential on purpose: each student keeps the single-review guarantees and one failure never blocks the rest.
  for (const item of items) {
    try {
      const submission = await reviewSubmission(ctx, task, item.studentId, item.attemptId, 'done', item.feedback);
      results.push({ studentId: item.studentId, ok: true, submission });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      results.push({ studentId: item.studentId, ok: false, code: error.code ?? 'ERROR' });
    }
  }
  return json({ results });
}
async function adminOverview(request: Request) {
  const ctx = await adminContext(request);
  const [users, classes, assignments, submissions] = await Promise.all(['users', 'classes', 'assignments', 'submissions'].map(name => db().collection(name).count().get()));
  return json({ userCount: users.data().count, classCount: classes.data().count, assignmentCount: assignments.data().count, submissionCount: submissions.data().count });
}
async function adminUsers(request:Request,uid?:string) {
 if(request.method==='GET')return handleAdminDirectory(request);
 return handleAdminConsole(request,['accounts',id(uid),'state']);
}

async function resetStudentCode(request: Request, classId: string, studentId: string) {
  const ctx = await requireTeacher(request);
  await managedClass(ctx, classId);
  const studentRef = db().doc(`classes/${classId}/students/${studentId}`);
  const {accessCode, authUid} = await withStudentCodes(1, async ([accessCode]) => {
    const authUid = await db().runTransaction(async tx => {
    const cls = await tx.get(db().doc(`classes/${classId}`));
    if (!cls.exists || !canManageClass(ctx.role, ctx.uid, cls.data()?.ownerUid)) throw new ApiError(403, '이 학급을 관리할 권한이 없어요.', 'FORBIDDEN');
    if ((await tx.get(db().doc(`studentCodes/${hash(accessCode)}`))).exists) throw new StudentCodeCollision();
    const student = await tx.get(studentRef);
    if (!student.exists) throw new ApiError(404, '학생을 찾을 수 없어요.');
    const uid = student.data()!.authUid;
    const userRef = db().doc(`users/${uid}`);
    const [user, oldCodes] = await Promise.all([tx.get(userRef), tx.get(db().collection('studentCodes').where('studentId', '==', studentId))]);
    const authVersion = (user.data()?.authVersion ?? 0) + 1;
    oldCodes.docs.forEach(code => tx.update(code.ref, {active: false, revokedAt: now()}));
    tx.create(db().doc(`studentCodes/${hash(accessCode)}`), { classId, studentId, authUid: uid, authVersion, active: true, createdAt: now(), codeFormat: 'numeric6', encryptedCode: sealStudentCode(accessCode, studentCodeBinding(classId, studentId, hash(accessCode))) });
    tx.update(userRef, { authVersion });
    tx.update(studentRef, { codeResetAt: now(), ...(!student.data()?.personalExhibition ? {personalExhibition: personalExhibition(student.data()?.createdAt || now())} : {}) });
    return uid;
  });
    return {accessCode, authUid};
  });
  forgetContext(authUid);
  try { await auth().revokeRefreshTokens(authUid); }
  catch (error) { if ((error as { code?: string }).code !== 'auth/user-not-found') throw error; }
  await audit(ctx, 'student.code-reset', authUid, { classId, studentId });
  return json({ accessCode, studentId });
}
async function adminOperations(request: Request) {
  const ctx = await adminContext(request);
  const [classes, submitted, pending, logs, ai] = await Promise.all([
    db().collection('classes').limit(200).get(),
    db().collection('uploads').where('status', '==', 'submitted').aggregate({ fileCount: AggregateField.count(), totalBytes: AggregateField.sum('size') }).get(),
    db().collection('uploads').where('status', '==', 'pending').count().get(),
    db().collection('adminAudit').orderBy('createdAt', 'desc').limit(50).get(),
    getAiOperations(),
  ]);
  const accountIds=[...new Set([...classes.docs.map(doc=>doc.data().ownerUid),...logs.docs.map(doc=>doc.data().actorUid)])].filter((uid):uid is string=>typeof uid==='string'&&/^[A-Za-z0-9_-]+$/.test(uid));
  const accountDocs=accountIds.length?await db().getAll(...accountIds.map(uid=>db().doc('users/'+uid))):[];
  return json({
    accounts:Object.fromEntries(accountDocs.map(doc=>[doc.id,doc.data()?.displayName||doc.data()?.email||'이름 없는 계정'])),
    classes: classes.docs.map(doc => { const value = doc.data(); return { id: doc.id, name: value.name, ownerUid: value.ownerUid, studentCount: value.studentCount ?? 0, year: value.year }; }),
    uploads: { fileCount: submitted.data().fileCount, totalBytes: submitted.data().totalBytes, pendingCount: pending.data().count },
    ai,
    audit: logs.docs.map(doc => { const value = doc.data(); return { id: doc.id, action: value.action, actorUid: value.actorUid, ...(value.target ? { targetUid: value.target } : {}), createdAt: value.createdAt }; }),
    health: { firebase: 'connected' },
  });
}

/** The homework check screen's reads; an unexpected failure there is kept in the failure log with its real cause. */
const teacherCheckStages: Record<string, 'classes' | 'list' | 'detail'> = {classes: 'classes', assignments: 'list', assignment: 'detail'};
const serverErrorCode = (error: unknown) => normalizeCode(String((error as {code?: unknown}).code ?? (error as Error)?.name ?? 'INTERNAL'));
/** One short line of the cause, with addresses and long tokens removed (no URLs, keys or student content). */
const serverErrorLine = (error: unknown) => String((error as Error)?.message ?? '').replace(/https?:\/\/\S+/g, '[url]').replace(/[A-Za-z0-9_\-]{40,}/g, '[…]').replace(/\s+/g, ' ').slice(0, 200);

export async function handle(request: Request, operation: string, parameter?: string, secondaryParameter?: string) {
  try {
    if (!['GET', 'HEAD'].includes(request.method)) assertOrigin(request);
    switch (operation) {
      case 'session': return await session(request);
      case 'me': return json(await getContext(request));
      case 'classes': return await classes(request);
      case 'students': return await students(request, id(parameter));
      case 'student-code': return await studentCode(request);
      case 'assignments': return await assignments(request);
      case 'assignment': return await assignmentDetail(request, id(parameter));
      case 'student-home': return await home(request);
      case 'student-seen': return json(await studentSeen(request));
      case 'student-character': return await character(request);
      case 'upload-init': return await initUpload(request);
      case 'submission-finalize': return await finalize(request);
      case 'submission-edit': return await editOwnSubmission(request, id(parameter));
      case 'submission-delete': return await deleteOwnSubmission(request, id(parameter));
      case 'submission-restore': return await restoreOwnSubmission(request, id(parameter));
      case 'review': return await review(request, id(parameter));
      case 'review-photo': return await reviewPhoto(request, id(parameter));
      case 'review-batch': return await reviewBatch(request, id(parameter));
      case 'admin-overview': return await adminOverview(request);
      case 'admin-users': return await adminUsers(request, parameter);
      case 'admin-operations': return await adminOperations(request);
      case 'reset-code': return await resetStudentCode(request, id(parameter), id(secondaryParameter));
      default: throw new ApiError(404, '요청한 기능을 찾을 수 없어요.');
    }
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message, code: error.code }, error.status);
    if (error instanceof RangeError) return json({ error: '날짜를 확인해 주세요.', code: 'INVALID_DATE' }, 400);
    // Do not log credentials, tokens, file URLs, student answers, or SDK error payloads.
    console.error('API operation failed', operation, (error as { code?: string }).code ?? 'INTERNAL');
    const checkStage = teacherCheckStages[operation];
    if (checkStage && request.method === 'GET') after(() => logServerFailure({flow: 'teacher', stage: checkStage, code: serverErrorCode(error), message: serverErrorLine(error), httpStatus: 500, ...(operation === 'assignment' && parameter ? {assignmentId: parameter} : {})}));
    return json({ error: '요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'INTERNAL_ERROR' }, 500);
  }
}
