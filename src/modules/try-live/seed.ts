import 'server-only';
import {createHash} from 'node:crypto';
import {auth as adminAuth, db} from '@/lib/server/admin';
import {guestbook, students, works, rooms} from '@/modules/try-demo/data';
import {docentItems} from '@/modules/try-demo/docent';
import {tryDemoClassId, tryDemoRooms, tryDemoUid} from './server-config';
import {tryDemoArtworkModules} from './config';

/**
 * The tour's demo teacher and class. Everything Berry can read or write for a visitor lives under this one teacher, and
 * resetTryDemo() puts it back to this starting state every night. Only documents owned by the demo teacher (or in the
 * demo class) are ever deleted.
 */
const PREFIX = 'try-demo/v1';
const OWNED = ['assignments', 'exhibitions', 'participationBoards', 'classPolls', 'teacherEvents', 'moduleGuestbooks'];
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const STICKERS = ['wonderful', 'imagination', 'colors', 'heart', 'story', 'effort'];

const kst = (now: number, daysFromToday: number, hour: number, minute = 0) => {
  const day = new Date(now + 9 * 3600_000); day.setUTCDate(day.getUTCDate() + daysFromToday); day.setUTCHours(hour, minute, 0, 0);
  return new Date(day.getTime() - 9 * 3600_000).toISOString();
};
const nextFriday = (now: number) => {const weekday = new Date(now + 9 * 3600_000).getUTCDay(); return (5 - weekday + 7) % 7 || 7;};

/** The demo teacher is a real Google-linked teacher account kept only for the tour (TRY_DEMO_TEACHER_UID). It must exist. */
async function ensureTeacher() {
  const uid = tryDemoUid();
  const user = await adminAuth().getUser(uid);
  if (!user.providerData.some(p => p.providerId === 'google.com')) throw new Error('The tour teacher must be a Google-linked teacher account.');
  await db().doc(`users/${uid}`).set({role: 'teacher', tryDemo: true}, {merge: true});
  return uid;
}

/** Everything this teacher owns is tour material: other classes (and their submissions) go too. */
async function clearOwned(uid: string, classId: string) {
  const classes = await db().collection('classes').where('ownerUid', '==', uid).get();
  const classIds = [...new Set([classId, ...classes.docs.map(doc => doc.id)])];
  for (const name of OWNED) {
    const docs = await db().collection(name).where('ownerUid', '==', uid).get();
    for (const doc of docs.docs) await db().recursiveDelete(doc.ref);
  }
  for (const id of classIds) {
    const subs = await db().collection('submissions').where('classId', '==', id).get();
    for (const doc of subs.docs) await db().recursiveDelete(doc.ref);
  }
  for (const doc of classes.docs) if (doc.id !== classId) await db().recursiveDelete(doc.ref);
  for (const path of [`teacherWorkspaces/${uid}`, `teacherNotebooks/${uid}`]) await db().recursiveDelete(db().doc(path));
}

export async function resetTryDemo(now = Date.now()) {
  const uid = await ensureTeacher(), classId = tryDemoClassId(), created = new Date(now).toISOString();
  await clearOwned(uid, classId);
  const classRef = db().doc(`classes/${classId}`);
  await db().recursiveDelete(classRef.collection('students'));
  await classRef.set({name: '햇살초 3학년 2반 (체험)', grade: '3', year: 2026, ownerUid: uid, createdAt: created, studentCount: students.length, tryDemo: true});
  const batch = db().batch();
  for (const s of students) batch.set(classRef.collection('students').doc(s.id), {id: s.id, number: s.number, name: s.name, classId, character: s.character, points: s.bomal, pointsEarnedTotal: s.bomal, createdAt: created});

  // Homework: one waiting to be checked, one with three missing, one already checked and hanging in the forest room.
  const homework = [
    {id: 'try-hw-space', title: '내가 가 보고 싶은 우주', description: '우주에 간다면 무엇을 만나고 싶나요? 상상해서 그리고 한 줄로 소개해 주세요.', submissionType: 'photo', dueAt: kst(now, nextFriday(now), 18), from: ['s1', 's2', 's3', 's4', 's5', 's9'], status: 'submitted'},
    {id: 'try-hw-reading', title: '독서 감상문', description: '이번 주에 읽은 책을 한 문단으로 소개해 주세요.', submissionType: 'text', dueAt: kst(now, 0, 23, 59), from: ['s1', 's2', 's3', 's5', 's6', 's7', 's9'], status: 'submitted'},
    {id: 'try-hw-taekwondo', title: '태권도 띠 발표 자료', description: '태권도 띠 색깔을 주제로 발표 자료를 만들고 목소리로 설명해 주세요.', submissionType: 'photo', dueAt: kst(now, -3, 18), from: ['s4', 's6', 's7'], status: 'done'},
  ];
  for (const hw of homework) {
    const reviewed = hw.status === 'done' ? hw.from.length : 0;
    batch.set(db().doc(`assignments/${hw.id}`), {classId, className: '햇살초 3학년 2반 (체험)', ownerUid: uid, title: hw.title, description: hw.description, submissionType: hw.submissionType, dueAt: hw.dueAt, targetStudentIds: students.map(s => s.id), targetCount: students.length, createdAt: kst(now, -4, 9), materials: [], submittedCount: hw.from.length, reviewedCount: reviewed, visibility: 'visible', visibilityVersion: 1, tryDemo: true});
    hw.from.forEach((studentId, i) => {
      const s = students.find(x => x.id === studentId)!;
      const submission = {id: `${hw.id}_${studentId}`, assignmentId: hw.id, classId, studentId, studentName: s.name, text: hw.submissionType === 'text' ? '책 속 주인공이 친구를 도와주는 장면이 가장 기억에 남았어요.' : '', title: hw.title, uploads: [], attemptId: 'a1', attemptNumber: 1, status: hw.status, feedback: hw.status === 'done' ? '발표 자료를 정성껏 만들었어요.' : '', submittedAt: kst(now, -1, 16, 10 + i * 7), reviewedAt: hw.status === 'done' ? kst(now, -2, 15) : null, fingerprint: `${hw.id}-${studentId}`, rewardGranted: hw.status === 'done', tryDemo: true};
      // Real submissions keep each attempt too; reviewing updates both, so the tour's copies need it as well.
      batch.set(db().doc(`submissions/${hw.id}_${studentId}`), submission);
      batch.set(db().doc(`submissions/${hw.id}_${studentId}/attempts/a1`), submission);
    });
  }

  // Rooms: the three the tour lets you walk into. Two works in the space room wait for approval.
  const roomDocs = [
    {id: tryDemoRooms.space.id, title: rooms.find(r => r.id === 'space')!.title, theme: 'saturn', works: works.filter(w => w.roomId === 'space').map(w => ({id: w.id, title: w.title, studentId: w.studentId, path: `${PREFIX}/art/${w.id}`}))},
    {id: tryDemoRooms.sea.id, title: rooms.find(r => r.id === 'sea')!.title, theme: 'coral', works: works.filter(w => w.roomId === 'sea').map(w => ({id: w.id, title: w.title, studentId: w.studentId, path: `${PREFIX}/art/${w.id}`}))},
    {id: tryDemoRooms.forest.id, title: '태권도 띠 발표 자료', theme: 'forest', works: docentItems.map(d => ({id: d.id, title: d.title, studentId: d.studentId, path: `${PREFIX}/docent/${d.id}`}))},
  ];
  for (const room of roomDocs) {
    const approved = room.works.length - (room.id === tryDemoRooms.space.id ? 2 : 0);
    batch.set(db().doc(`exhibitions/${room.id}`), {title: room.title, description: '', classId, className: '햇살초 3학년 2반 (체험)', ownerUid: uid, commentsEnabled: true, grade: '3', year: 2026, theme: room.theme, createdAt: kst(now, -10, 9), updatedAt: created, artworkCount: room.works.length, approvedCount: approved, publicSharingEnabled: true, artworkModules: tryDemoArtworkModules, status: 'open', allowStudentUploads: true, tryDemo: true});
    room.works.forEach((w, i) => {
      const s = students.find(x => x.id === w.studentId)!;
      batch.set(db().doc(`exhibitions/${room.id}/artworks/${w.id}`), {id: w.id, exhibitionId: room.id, classId, uploaderUid: uid, studentId: s.id, studentName: s.name, studentNumber: s.number, title: w.title, description: '', status: i >= approved ? 'pending' : 'approved', feedback: '', displayPath: `${w.path}.webp`, thumbnailPath: `${w.path}-thumb.webp`, width: 1200, height: 900, storedBytes: 0, createdAt: kst(now, -2, 10, i), reviewedAt: i >= approved ? null : kst(now, -1, 9), commentCount: 0, reactionCounts: {colors: 0, idea: 0, story: 0}});
    });
  }
  await batch.commit();
  await seedGuestbooks(uid, classId, roomDocs, now);
  return {uid, classId, homework: homework.length, rooms: roomDocs.length};
}

/**
 * QR viewing links for the three rooms (fixed, so the tour page can open them) and a few warm notes and praise stickers
 * under the approved works, written the way the guestbook module writes them.
 */
async function seedGuestbooks(uid: string, classId: string, roomDocs: {id: string; works: {id: string; title: string; studentId: string}[]}[], now: number) {
  const batch = db().batch(), created = new Date(now).toISOString();
  for (const room of Object.values(tryDemoRooms)) {
    batch.set(db().doc(`exhibitionShares/${room.id}`), {token: room.share, createdAt: created});
    batch.set(db().doc(`exhibitionShareLinks/${sha(room.share)}`), {exhibitionId: room.id});
  }
  for (const room of roomDocs) {
    const approved = room.works.length - (room.id === tryDemoRooms.space.id ? 2 : 0);
    room.works.slice(0, approved).forEach((w, i) => {
      const root = db().doc(`moduleGuestbooks/${sha(`exhibition:${room.id}:${w.id}`)}`);
      const friends = students.filter(s => s.id !== w.studentId).slice(i % 3, i % 3 + 1 + (i % 3));
      const rows = [
        ...friends.map((s, k) => ({key: `try-${s.id}`, type: 'sticker', sticker: STICKERS[(i + k) % STICKERS.length], text: '', authorName: s.name, authorRole: 'student'})),
        ...(guestbook[w.id] ?? []).map(note => ({key: `try-${sha(note.from).slice(0, 12)}`, type: 'comment', sticker: '', text: note.text, authorName: note.from,
          authorRole: note.from.endsWith('선생님') ? 'teacher' : students.some(s => s.name === note.from) ? 'student' : 'visitor'})),
      ];
      rows.forEach((row, k) => {
        const value = {type: row.type, text: row.text, sticker: row.sticker, authorName: row.authorName, authorRole: row.authorRole, authorKey: sha(row.key), status: 'approved', createdAt: kst(now, -1, 10 + k, i), version: `try-${w.id}-${k}`, tryDemo: true};
        const entryId = `${value.authorKey}_${row.type}`;
        batch.set(root.collection('entries').doc(entryId), value);
        batch.set(root.collection('published').doc(entryId), value);
      });
      batch.set(root, {ownerUid: uid, classId, containerKey: `exhibition:${room.id}`, targetId: w.id, title: w.title, pendingCount: 0, count: rows.length, updatedAt: created, tryDemo: true});
    });
  }
  await batch.commit();
}
