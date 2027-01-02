/**
 * Builds the pseudonymous ontology (ONTOLOGY_FULL_MAP.md) from mirrored Firestore documents.
 * One rule per collection id. A rule returns the nodes and links one document contributes; the writer replaces
 * everything that document contributed before (links carry `src` = the document path).
 * Invariants: students only as "학생 NN"; no body text (titles cut to 80, fixed summaries); sensitive records skipped.
 */
import {effectiveTags} from './topic-tags.mjs';

export const NODE_TYPES = ['class', 'student', 'assignment', 'exhibition', 'board', 'book', 'quiz', 'review', 'subject', 'unit', 'playground', 'point_goal',
  'card_set', 'canvas', 'poll', 'neighborhood', 'event', 'date', 'lesson', 'timetable', 'work_item', 'official_doc', 'note', 'school_event', 'guestbook', 'voice', 'artbook', 'attachment', 'concept'];
export const RELATIONS = ['belongs_to', 'assigned_to', 'submitted', 'late', 'missed', 'reviewed', 'redo', 'made', 'shown_in', 'linked_to', 'posted', 'reading', 'finished',
  'quiz_scored', 'joined', 'weak_at', 'covers', 'has_unit', 'played', 'donated', 'practiced', 'voted', 'on_date', 'deadline', 'observed', 'logged', 'for_class',
  'attached_to', 'related_to', 'created', 'shared_diary', 'scheduled'];

const cut = (value, n = 80) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value?.$ts ? value.$ts.slice(0, 10) : null;
const when = value => typeof value === 'string' ? Date.parse(value) : value?.$ts ? Date.parse(value.$ts) : NaN;
const key = value => cut(value, 60).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-');
export const alias = number => `학생 ${String(number).padStart(2, '0')}`;
const n = (id, node_type, label, extra = {}) => ({id, node_type, label_masked: cut(label) || node_type, summary: extra.summary ?? null, source_ref: extra.ref ?? null, metadata: extra.meta ?? {}, stub: !!extra.stub});
const e = (from_node, relation, to_node, evidence, metadata = {}) => ({from_node, relation, to_node, weight: 1, source_type: 'rule', confidence: 1, status: 'confirmed', evidence: cut(evidence, 200), metadata});
const stub = (id, node_type, label) => n(id, node_type, label, {stub: true});
/** Share of correct answers (0-100) in a {question: {correct}} map, or null. */
const rate = answers => {
  const list = Object.values(answers ?? {}).filter(item => typeof item?.correct === 'boolean');
  return list.length ? Math.round(list.filter(item => item.correct).length / list.length * 100) : null;
};
/** A rule link "weak at" when a score is under 60 (scores are 0-100). */
const weak = (from, to, score, why) => typeof score === 'number' && score < 60 ? [e(from, 'weak_at', to, why, {score})] : [];
/** A room's hashtags for the map, without any that hold a child's name. */
async function safeTags(data, look) {
  const names = data.classId && look.names ? await look.names(data.classId) : [];
  return effectiveTags(data).filter(tag => !names.some(name => tag.includes(name.toLowerCase()))).slice(0, 5);
}
const classNode = c => stub(`class:${c}`, 'class', '학급');
const dateNode = d => stub(`date:${d}`, 'date', d);
const unitNodes = (subject, unit) => {
  if (!unit) return {nodes: [], id: null};
  const s = cut(subject || '교과', 30), id = `unit:${key(s)}:${key(unit)}`;
  return {id, nodes: [stub(`subject:${key(s)}`, 'subject', s), stub(id, 'unit', `${s} · ${cut(unit, 60)}`)], edges: [e(`subject:${key(s)}`, 'has_unit', id, '교육과정 단원')]};
};

/** Collections that never become map nodes (accounts, logs, caches, storage counters). Listed so the unmapped check stays quiet. */
export const NOT_ON_MAP = new Set(['users', 'platformRoles', 'featureAccess', 'runtimeConfig', 'toolPreferences', 'berryAudit', 'berryConfirmations', 'activityDaily', 'activitySummary',
  'usageDaily', 'aiJobs', 'adminAudit', 'adminActions', 'adminAssets', 'adminJobs', 'adminQuarantines', 'adminSnapshots', 'inquiries', 'inquiryStats', 'developerMailbox',
  'dictionaryAiCache', 'neighborhoodMapCache', 'studentSeen', 'bookData', 'homeworkSync', 'homeworkSyncRuns', 'photoTidyJobs', 'uploadTransferStats', 'teacherPlans', 'toolBoards', 'exhibitionStorage',
  'participationStorage', 'assignmentStorage', 'moduleVoiceStorage', 'cardSpeakingStorage', 'storageExports', 'parts', 'exhibitionAssetCleanup', 'exhibitionUploads',
  'uploads', 'videoJobs', 'videoSubmissionSlots', 'submissionTrash', 'homeworkFileArchives', 'assignmentMaterials', 'exhibitionShares', 'exhibitionShareLinks',
  'participationBoardShares', 'participationBoardShareLinks', 'cardReportShares', 'cardReportSharePointers', 'cardMutationRequests', 'pointRequests', 'readingShares',
  'readingBerryUsage', 'diaryRecoveryRequests', 'legacyAssets', 'spacePhotos', 'spaceReceipts', 'photos', 'room', 'mySpace', 'diaries', 'diaryPages', 'personalDiaries',
  'teacherNotebooks', 'teacherWorkspaces', 'audit', 'canvasAssets', 'canvasEvents', 'canvasRevisions', 'canvasWriters', 'readerGrants', 'versions', 'engagement', 'comments',
  'reactions', 'passports', 'studentWorks', 'published', 'entries:moduleGuestbooks', 'batches', 'testRequests', 'plays', 'cardSetVersions', 'cardFolders', 'cardClassSettings',
  'cardNotes', 'messages', 'cardStudentLinks', 'dailyQuizPacks', 'dailyQuizOperations', 'dailyQuizLabs', 'dailyQuizDays', 'dailyQuizRanges', 'dailyQuizYears', 'migrations',
  'ledger', 'progress', 'sessions', 'skills', 'playgroundYears', 'playgroundItems', 'playgroundLists', 'playInvites', 'playRoomLimits', 'playRoomCodes', 'playPairDays',
  'players', 'rounds', 'answers', 'settlements', 'spelling', 'daily', 'days', 'active', 'settings', 'lessonReviewUploads', 'lessonRecords', 'teacherReports', 'changes',
  'sources', 'schoolInfo', 'classArtbookOwners', 'moduleArtbookOwners', 'teacherEvents', 'workspaceFiles', 'folders', 'recordings', 'attempts', 'tests',
  'cardMisses', 'cardSpeaking', 'cardGameScores', 'readingQuotes', 'readingAlerts', 'pointLedger', 'todos', 'studentSummaries',
  'lessonReviewItems', 'votes', 'teacherAttachments', 'classNotices', 'classNoticeReads', 'classNoticeShares', 'classNoticeShareLinks', 'rollingPaperNotes', 'coloringSheets', 'coloringWorks', 'coloringQuota', 'exhibitionVisits', 'exhibitionHalls', 'playRooms', 'selftest', 'learners', 'log',
  // The works layer (works.mjs) holds the added pictures; the picks are the teacher's own list, read where it is used.
  'classBookPicks', 'classBookDrawers', 'classBookAdded',
  // One-day timetable changes: the weekly timetable node already carries the subjects.
  'timetableDays',
  // 교실 하루: attendance and reasons are sealed and sensitive; its lessons are on the map through the lesson log.
  'classDays',
  // Photos being hung in a room by Berry: a week's bookkeeping; the hung works are on the map themselves.
  'hangs']);

/**
 * ctx: {path, parts, data, look} where look has async classOwner(classId), studentNumber(classId, studentId),
 * submittedStudents(assignmentId), assignment(assignmentId). Returns {uid, nodes, edges} or null (nothing to add).
 */
export const RULES = {
  async classes({parts, data}) {
    if (parts.length !== 2) return null;
    return {uid: data.ownerUid, nodes: [n(`class:${parts[1]}`, 'class', data.name || '학급', {ref: parts[1], meta: {grade: data.grade ?? null, year: data.year ?? null, students: data.studentCount ?? null}})], edges: []};
  },
  async students({parts, data, look}) {
    if (parts[0] !== 'classes' || !Number.isInteger(data.number)) return null;
    const c = parts[1], id = `student:${c}:${String(data.number).padStart(2, '0')}`;
    return {uid: await look.classOwner(c), nodes: [classNode(c), n(id, 'student', alias(data.number), {meta: {classId: c, number: data.number, points: data.points ?? null, pointsEarnedTotal: data.pointsEarnedTotal ?? null, xp: data.xp ?? null}})],
      edges: [e(id, 'belongs_to', `class:${c}`, '학급 명단')]};
  },
  async assignments({parts, data, look}) {
    const a = parts[1], c = data.classId, uid = data.ownerUid || await look.classOwner(c);
    const due = data.dueAt?.$ts ?? data.dueAt ?? null, hidden = data.visibility === 'hidden' || !!data.hiddenAt;
    const nodes = [classNode(c), n(`assignment:${a}`, 'assignment', data.title || '숙제', {ref: a, summary: hidden ? '숨김' : due && Date.parse(due) < Date.now() ? '마감 지남' : '진행 중',
      meta: {classId: c, dueAt: due, submissionType: data.submissionType ?? null, targetCount: data.targetCount ?? null, submittedCount: data.submittedCount ?? null, reviewedCount: data.reviewedCount ?? null, createdAt: data.createdAt ?? null}})];
    const edges = [e(`assignment:${a}`, 'assigned_to', `class:${c}`, '학급에 낸 숙제')];
    if (data.createdAt) {nodes.push(dateNode(day(data.createdAt))); edges.push(e(`assignment:${a}`, 'created', `date:${day(data.createdAt)}`, '낸 날'));}
    if (due) {nodes.push(dateNode(day(due))); edges.push(e(`assignment:${a}`, 'deadline', `date:${day(due)}`, '마감일'));}
    // Missed: past the deadline, targeted (or whole class) and no submission.
    if (due && Date.parse(due) < Date.now() && !hidden) {
      const done = await look.submittedStudents(a), roster = await look.roster(c);
      const targets = Array.isArray(data.targetStudentIds) && data.targetStudentIds.length ? data.targetStudentIds : roster.map(s => s.id);
      for (const sid of targets) {
        if (done.has(sid)) continue;
        const number = roster.find(s => s.id === sid)?.number;
        if (!Number.isInteger(number)) continue;
        const sNode = `student:${c}:${String(number).padStart(2, '0')}`;
        nodes.push(stub(sNode, 'student', alias(number)));
        edges.push(e(sNode, 'missed', `assignment:${a}`, '마감까지 제출하지 않음'));
      }
    }
    return {uid, nodes, edges};
  },
  async submissions({parts, data, look}) {
    if (parts.length !== 2 || !data.assignmentId || !data.studentId) return null;
    const c = data.classId, number = await look.studentNumber(c, data.studentId);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`, aNode = `assignment:${data.assignmentId}`, assignment = await look.assignment(data.assignmentId);
    const due = assignment?.dueAt?.$ts ?? assignment?.dueAt ?? null, late = !!(due && data.submittedAt && when(data.submittedAt) > Date.parse(due));
    const edges = [e(sNode, late ? 'late' : 'submitted', aNode, late ? '마감 뒤 제출' : '제출', {status: data.status ?? null, attempt: data.attemptNumber ?? null, at: data.submittedAt ?? null})];
    if (data.reviewedAt) edges.push(e(sNode, 'reviewed', aNode, '선생님 검사 완료', {at: data.reviewedAt}));
    if (/redo|retry|return/i.test(String(data.status ?? ''))) edges.push(e(sNode, 'redo', aNode, '다시 하기 요청'));
    return {uid: await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), stub(aNode, 'assignment', assignment?.title || '숙제')], edges, clear: [{from_node: sNode, relation: 'missed', to_node: aNode}]};
  },
  async exhibitions({parts, data, look}) {
    if (parts.length !== 2) return null;
    const x = `exhibition:${parts[1]}`, c = data.classId, nodes = [n(x, 'exhibition', data.title || '전시', {ref: parts[1], meta: {theme: data.theme ?? null, artworks: data.artworkCount ?? null, approved: data.approvedCount ?? null, status: data.status ?? null, tags: await safeTags(data, look)}})], edges = [];
    if (c) {nodes.push(classNode(c)); edges.push(e(x, 'for_class', `class:${c}`, '학급 전시'));}
    // Every homework that hangs here, not only the one the room was opened for.
    for (const a of new Set([data.linkedAssignmentId, ...(Array.isArray(data.linkedAssignmentIds) ? data.linkedAssignmentIds : [])].filter(v => typeof v === 'string' && v))) {nodes.push(stub(`assignment:${a}`, 'assignment', '숙제')); edges.push(e(`assignment:${a}`, 'shown_in', x, '숙제가 전시로 넘어감'));}
    return {uid: data.ownerUid || await look.classOwner(c), nodes, edges};
  },
  async artworks({parts, data, look}) {
    if (parts[0] !== 'exhibitions') return null;
    const c = data.classId, number = Number.isInteger(data.studentNumber) ? data.studentNumber : await look.studentNumber(c, data.studentId);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`, x = `exhibition:${parts[1]}`;
    return {uid: await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), stub(x, 'exhibition', '전시')], edges: [e(sNode, 'made', x, '전시 작품', {status: data.status ?? null, mediaType: data.mediaType ?? null})]};
  },
  async participationBoards({parts, data, look}) {
    if (parts.length !== 2) return null;
    const b = `board:${parts[1]}`, c = data.classId, nodes = [n(b, 'board', data.title || '보드', {ref: parts[1], meta: {posts: data.postCount ?? null, participants: data.participantCount ?? null, status: data.status ?? null}})], edges = [];
    if (c) {nodes.push(classNode(c)); edges.push(e(b, 'for_class', `class:${c}`, '학급 보드'));}
    if (data.linkedAssignmentId) {nodes.push(stub(`assignment:${data.linkedAssignmentId}`, 'assignment', '숙제')); edges.push(e(`assignment:${data.linkedAssignmentId}`, 'linked_to', b, '숙제와 연동된 보드'));}
    return {uid: data.ownerUid || await look.classOwner(c), nodes, edges};
  },
  /** 롤링페이퍼 한 판 = 보드 노드(kind rolling_paper) —학급. 쪽지(누가 누구에게, 내용)는 지도에 넣지 않는다. */
  async rollingPapers({parts, data, look}) {
    if (parts.length !== 2 || data.deletedAt) return null;
    const b = `board:rp-${parts[1]}`, c = data.classId, nodes = [n(b, 'board', data.title || '롤링페이퍼', {ref: parts[1], meta: {kind: 'rolling_paper', status: data.status ?? null, template: data.template ?? null}})], edges = [];
    if (c) {nodes.push(classNode(c)); edges.push(e(b, 'for_class', `class:${c}`, '학급 롤링페이퍼'));}
    return {uid: data.ownerUid || await look.classOwner(c), nodes, edges};
  },
  /** 나눠 준 컬러링 한 장 = 보드 노드(kind coloring) —학급. 아이마다의 그림과 선생님 도안은 지도에 넣지 않는다. */
  async coloringTasks({parts, data, look}) {
    if (parts.length !== 2 || data.deletedAt) return null;
    const b = `board:cl-${parts[1]}`, c = data.classId, nodes = [n(b, 'board', data.title || '컬러링', {ref: parts[1], meta: {kind: 'coloring', status: data.status ?? null}})], edges = [];
    if (c) {nodes.push(classNode(c)); edges.push(e(b, 'for_class', `class:${c}`, '학급 컬러링'));}
    if (data.room?.id) {nodes.push(stub(`exhibition:${data.room.id}`, 'exhibition', data.room.title || '전시')); edges.push(e(b, 'linked_to', `exhibition:${data.room.id}`, '컬러링을 건 전시실'));}
    return {uid: data.ownerUid || await look.classOwner(c), nodes, edges};
  },
  async participants({parts, data, look}) {
    if (parts[0] !== 'participationBoards' || !data.authorStudentId) return null;
    const board = await look.doc(`participationBoards/${parts[1]}`), c = board?.classId;
    const number = Number.isInteger(data.authorNumber) ? data.authorNumber : await look.studentNumber(c, data.authorStudentId);
    if (!c || !Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`;
    return {uid: board.ownerUid || await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), stub(`board:${parts[1]}`, 'board', board.title || '보드')],
      edges: [e(sNode, 'posted', `board:${parts[1]}`, '보드에 글을 씀', {posts: data.postCount ?? 0, comments: data.commentCount ?? 0})]};
  },
  async posts() {return null;},
  async readingBooks({parts, data, look}) {
    if (parts[0] !== 'classes' || parts[2] !== 'students') return null;
    const c = parts[1], number = await look.studentNumber(c, parts[3]);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`, book = `book:${key(data.title)}`, done = data.status === 'finished' || !!data.finishedOn;
    return {uid: await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), n(book, 'book', data.title || '책', {meta: {author: cut(data.author, 40)}})],
      edges: [e(sNode, done ? 'finished' : 'reading', book, done ? '완독' : '읽는 중', {startedOn: data.startedOn ?? null, finishedOn: data.finishedOn ?? null, entries: data.entryCount ?? 0, exhibit: data.exhibit?.state ?? null})]};
  },
  async dailyQuizScores({parts, data, look}) {
    if (parts[0] !== 'classes' || parts[2] !== 'students') return null;
    const c = parts[1], number = await look.studentNumber(c, parts[3]);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`, q = `quiz:${c}:${data.grade ?? parts[5]}`;
    const entries = data.entries && typeof data.entries === 'object' ? Object.values(data.entries) : [];
    const totals = entries.reduce((acc, item) => {for (const [k, v] of Object.entries(item ?? {})) if (typeof v === 'number') acc[k] = (acc[k] ?? 0) + v; return acc;}, {});
    // Keys look like "2026-10-27_math": average correct answers per subject.
    const bySubject = {};
    for (const [entryKey, item] of Object.entries(data.entries ?? {})) {
      const subject = entryKey.split('_')[1];
      if (!subject || typeof item?.correct !== 'number') continue;
      (bySubject[subject] ??= []).push(item.correct);
    }
    for (const [subject, list] of Object.entries(bySubject)) totals[`avg_${subject}`] = Math.round(list.reduce((a, b) => a + b, 0) / list.length * 10) / 10;
    return {uid: await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), n(q, 'quiz', `${data.grade ?? ''}학년 일일 퀴즈`), classNode(c)],
      edges: [e(q, 'for_class', `class:${c}`, '학급 퀴즈'), e(sNode, 'quiz_scored', q, '퀴즈 기록', {days: entries.length, ...totals})]};
  },
  async lessonReviews({parts, data, look}) {
    if (parts[0] !== 'classes') return null;
    const c = parts[1], r = `review:${parts[3]}`, unit = unitNodes(data.subject, data.unit);
    const nodes = [classNode(c), n(r, 'review', data.title || '복습', {ref: parts[3], meta: {subject: data.subject ?? null, unit: data.unit ?? null, status: data.status ?? null, questions: Array.isArray(data.questions) ? data.questions.length : null}}), ...unit.nodes];
    const edges = [e(r, 'for_class', `class:${c}`, '학급 복습'), ...(unit.edges ?? [])];
    if (unit.id) edges.push(e(r, 'covers', unit.id, '복습 단원'));
    for (const concept of (Array.isArray(data.concepts) ? data.concepts : []).slice(0, 20)) {
      const name = typeof concept === 'string' ? concept : concept?.name ?? concept?.title;
      if (!name) continue;
      nodes.push(stub(`concept:${key(name)}`, 'concept', name)); edges.push(e(r, 'covers', `concept:${key(name)}`, '복습 개념'));
    }
    return {uid: data.ownerUid || await look.classOwner(c), nodes, edges};
  },
  async lessonReviewRuns({parts, data, look}) {
    if (parts[0] !== 'classes' || parts[2] !== 'students' || !data.lessonId) return null;
    const c = parts[1], number = await look.studentNumber(c, parts[3]);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`;
    return {uid: await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), stub(`review:${data.lessonId}`, 'review', '복습')],
      edges: [e(sNode, 'joined', `review:${data.lessonId}`, '복습 참여', {phase: data.phase ?? null, pretest: rate(data.pretest), retest: rate(data.retest)}),
        ...weak(sNode, `review:${data.lessonId}`, rate(data.retest) ?? rate(data.pretest), '복습 문제 정답률 60% 미만')]};
  },
  async playgroundScores({parts, data, look}) {
    if (parts[0] !== 'classes' || parts[2] !== 'students') return null;
    const c = parts[1], number = await look.studentNumber(c, parts[3]);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`, p = `playground:${c}`;
    const answered = Number(data.answered) || 0, correct = Number(data.correct) || 0;
    return {uid: await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), n(p, 'playground', '말놀이터'), classNode(c)],
      edges: [e(p, 'for_class', `class:${c}`, '학급 말놀이터'), e(sNode, 'played', p, '말놀이터 기록', {games: data.games ?? 0, wins: data.wins ?? 0, correct, answered, rate: answered ? Math.round(correct / answered * 100) : null}),
        ...weak(sNode, p, answered >= 10 ? Math.round(correct / answered * 100) : null, '말놀이터 정답률 60% 미만(10문제 이상)')]};
  },
  async pointGoals({parts, data, look}) {
    if (parts[0] !== 'classes') return null;
    const c = parts[1], g = `point_goal:${parts[3]}`, nodes = [classNode(c), n(g, 'point_goal', data.title || '보말 목표', {summary: data.status ?? null, meta: {target: data.target ?? null, raised: data.raised ?? null, dueAt: data.dueAt ?? null}})];
    const edges = [e(g, 'for_class', `class:${c}`, '학급 보말 목표')];
    for (const [sid, amount] of Object.entries(data.donors ?? {}).slice(0, 60)) {
      const number = await look.studentNumber(c, sid);
      if (!Number.isInteger(number)) continue;
      const sNode = `student:${c}:${String(number).padStart(2, '0')}`;
      nodes.push(stub(sNode, 'student', alias(number))); edges.push(e(sNode, 'donated', g, '보말 기부', {amount: typeof amount === 'number' ? amount : amount?.amount ?? null}));
    }
    return {uid: await look.classOwner(c), nodes, edges};
  },
  async cardSets({parts, data}) {
    if (parts.length !== 2) return null;
    return {uid: data.ownerUid, nodes: [n(`card_set:${parts[1]}`, 'card_set', data.title || '카드 세트', {ref: parts[1], meta: {type: data.type ?? null, cards: data.cardCount ?? null, archived: !!data.archived}})], edges: []};
  },
  async cardClassSets({parts, data, look}) {
    if (parts.length !== 2 || !data.setId) return null;
    const c = data.classId, set = `card_set:${data.setId}`;
    return {uid: data.ownerUid || await look.classOwner(c), nodes: [classNode(c), stub(set, 'card_set', data.title || '카드 세트')], edges: [e(set, 'assigned_to', `class:${c}`, '학급에 배부한 카드', {distributionId: parts[1], dueAt: data.dueAt ?? null, active: data.active ?? null})]};
  },
  async cardProgress({parts, data, look}) {
    if (parts.length !== 2 || !data.distributionId) return null;
    const c = data.classId, number = await look.studentNumber(c, data.studentId), dist = await look.doc(`cardClassSets/${data.distributionId}`);
    if (!Number.isInteger(number) || !dist?.setId) return null;
    const sNode = `student:${c}:${String(number).padStart(2, '0')}`, set = `card_set:${dist.setId}`;
    return {uid: data.ownerUid || await look.classOwner(c), nodes: [stub(sNode, 'student', alias(number)), stub(set, 'card_set', dist.title || '카드 세트')],
      edges: [e(sNode, 'practiced', set, '카드 연습', {attempts: data.attempts ?? 0, best: data.bestScore ?? null, latest: data.latestScore ?? null, mistakes: data.mistakes ? Object.keys(data.mistakes).length : 0}),
        ...weak(sNode, set, typeof data.latestScore === 'number' && data.attempts ? data.latestScore : null, '카드 최근 점수 60점 미만')]};
  },
  async classCanvases({parts, data, look}) {
    if (parts.length !== 2) return null;
    const c = data.classId;
    return {uid: data.ownerUid || await look.classOwner(c), nodes: [classNode(c), n(`canvas:${parts[1]}`, 'canvas', data.title || '캔버스', {summary: data.status ?? null})], edges: [e(`canvas:${parts[1]}`, 'for_class', `class:${c}`, '학급 캔버스')]};
  },
  async classPolls({parts, data, look}) {
    if (parts.length !== 2) return null;
    const c = data.classId, p = `poll:${parts[1]}`, nodes = [classNode(c), n(p, 'poll', data.title || '투표', {summary: data.status ?? null, meta: {votes: data.totalVotes ?? 0}})], edges = [e(p, 'for_class', `class:${c}`, '학급 투표')];
    if (data.sourceId && data.sourceKind) {
      const kind = {assignment: 'assignment', board: 'board', exhibition: 'exhibition'}[data.sourceKind];
      if (kind) {nodes.push(stub(`${kind}:${data.sourceId}`, kind, kind)); edges.push(e(p, 'related_to', `${kind}:${data.sourceId}`, '투표 출처'));}
    }
    return {uid: data.ownerUid || await look.classOwner(c), nodes, edges};
  },
  async neighborhoodPacks({parts, data}) {
    if (parts[0] !== 'users') return null;
    const p = `neighborhood:${parts[3]}`, unit = unitNodes('사회', data.unit), nodes = [n(p, 'neighborhood', data.title || '동네 탐험', {meta: {region: cut(data.region, 40), grade: data.grade ?? null}}), ...unit.nodes], edges = [...(unit.edges ?? [])];
    if (data.classId) {nodes.push(classNode(data.classId)); edges.push(e(p, 'for_class', `class:${data.classId}`, '학급 수업 자료'));}
    if (unit.id) edges.push(e(p, 'covers', unit.id, '동네 탐험 단원'));
    return {uid: parts[1], nodes, edges};
  },
  async diaryShares({data, look}) {
    if (!data.recipientUid || !data.classId || !data.studentId) return null;
    const number = await look.studentNumber(data.classId, data.studentId);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${data.classId}:${String(number).padStart(2, '0')}`;
    // Only that a diary was shared, never what it says.
    return {uid: data.recipientUid, nodes: [stub(sNode, 'student', alias(number)), classNode(data.classId)], edges: [e(sNode, 'shared_diary', `class:${data.classId}`, '선생님께 일기 공유')]};
  },
  async calendar({parts, data}) {
    if (parts[0] !== 'teacherWorkspaces' || data.sensitivity === 'sensitive') return null;
    const ev = `event:${parts[3]}`, start = day(data.start), nodes = [n(ev, 'event', data.title || '일정', {summary: data.kind ?? null, meta: {start: data.start ?? null, end: data.end ?? null, allDay: !!data.allDay, source: data.source ?? null}})], edges = [];
    if (start) {nodes.push(dateNode(start)); edges.push(e(ev, 'on_date', `date:${start}`, '일정 날짜'));}
    if (data.classId) {nodes.push(classNode(data.classId)); edges.push(e(ev, 'for_class', `class:${data.classId}`, '학급 일정'));}
    if (data.assignmentId) {nodes.push(stub(`assignment:${data.assignmentId}`, 'assignment', '숙제')); edges.push(e(ev, 'related_to', `assignment:${data.assignmentId}`, '숙제 마감 일정'));}
    return {uid: parts[1], nodes, edges};
  },
  async lessons({parts, data}) {
    if (parts[0] !== 'teacherWorkspaces') return null;
    const d = data.date || parts[3], l = `lesson:${d}`, nodes = [n(l, 'lesson', `수업 일지 ${d}`, {meta: {entries: Array.isArray(data.entries) ? data.entries.length : 0}}), dateNode(d)], edges = [e(l, 'on_date', `date:${d}`, '수업한 날')];
    for (const entry of (Array.isArray(data.entries) ? data.entries : []).slice(0, 12)) {
      const unit = unitNodes(entry?.subject, entry?.unit);
      nodes.push(...unit.nodes); edges.push(...(unit.edges ?? []));
      if (unit.id) edges.push(e(l, 'covers', unit.id, `${entry.period ?? ''}교시 수업`));
      else if (entry?.subject) {nodes.push(stub(`subject:${key(entry.subject)}`, 'subject', entry.subject)); edges.push(e(l, 'covers', `subject:${key(entry.subject)}`, '수업 교과'));}
    }
    return {uid: parts[1], nodes, edges};
  },
  async items({parts, data}) {
    if (parts[0] !== 'teacherWorkspaces' || data.sensitivity === 'sensitive') return null;
    const w = `work_item:${parts[3]}`, nodes = [n(w, 'work_item', data.title || '업무', {summary: data.type ?? null, meta: {tags: (data.tags ?? []).slice(0, 8), dueAt: data.dueAt ?? null, hasFile: !!data.file}})], edges = [];
    const due = day(data.dueAt);
    if (due) {nodes.push(dateNode(due)); edges.push(e(w, 'deadline', `date:${due}`, '업무 마감'));}
    if (data.classId) {nodes.push(classNode(data.classId)); edges.push(e(w, 'for_class', `class:${data.classId}`, '학급 업무'));}
    return {uid: parts[1], nodes, edges};
  },
  async officialDocs({parts, data}) {
    if (parts[0] !== 'teacherWorkspaces') return null;
    const o = `official_doc:${parts[3]}`, nodes = [n(o, 'official_doc', data.title || '공문', {summary: data.done ? '처리 완료' : '처리 전', meta: {sender: cut(data.sender, 40), docNumber: cut(data.docNumber, 40), actions: Array.isArray(data.actions) ? data.actions.length : 0}})], edges = [];
    for (const deadline of (Array.isArray(data.deadlines) ? data.deadlines : []).slice(0, 6)) {
      const d = day(deadline?.date ?? deadline?.due);
      if (!d) continue;
      nodes.push(dateNode(d)); edges.push(e(o, 'deadline', `date:${d}`, cut(deadline?.label ?? deadline?.title ?? '공문 마감', 60)));
      if (deadline.eventId) {nodes.push(stub(`event:${deadline.eventId}`, 'event', '공문 일정')); edges.push(e(o, 'scheduled', `event:${deadline.eventId}`, '달력에 넣은 공문 마감'));}
    }
    return {uid: parts[1], nodes, edges};
  },
  async entries({parts, data, look}) {
    // Notebook observations only (guestbook and diary entries are not on the map). Sensitive ones never.
    if (parts[0] !== 'teacherNotebooks' || data.sensitive) return null;
    const note = `note:${parts[3]}`, d = day(data.date), nodes = [n(note, 'note', `관찰 기록 ${d ?? ''}`, {summary: (data.tags ?? []).slice(0, 3).join(', ') || null, meta: {tags: (data.tags ?? []).slice(0, 8)}})], edges = [];
    if (d) {nodes.push(dateNode(d)); edges.push(e(note, 'on_date', `date:${d}`, '기록한 날'));}
    for (const ref of (Array.isArray(data.students) ? data.students : []).slice(0, 40)) {
      const c = ref?.classId, sid = ref?.studentId ?? ref?.id, number = Number.isInteger(ref?.number) ? ref.number : await look.studentNumber(c, sid);
      if (!c || !Number.isInteger(number)) continue;
      const sNode = `student:${c}:${String(number).padStart(2, '0')}`;
      nodes.push(stub(sNode, 'student', alias(number))); edges.push(e(sNode, 'observed', note, '교무수첩 관찰'));
    }
    return {uid: parts[1], nodes, edges};
  },
  async studentLogs({parts, data, look}) {
    if (parts[0] !== 'teacherWorkspaces' || !data.studentId) return null;
    const ref = await look.studentAnywhere(data.studentId);
    if (!ref) return null;
    const sNode = `student:${ref.classId}:${String(ref.number).padStart(2, '0')}`, d = day(data.date);
    if (!d) return null;
    return {uid: parts[1], nodes: [stub(sNode, 'student', alias(ref.number)), dateNode(d)], edges: [e(sNode, 'logged', `date:${d}`, `누가기록(${cut(data.kind, 20) || '기록'})`)]};
  },
  async curriculumPlans({parts, data}) {
    if (parts.length !== 2) return null;
    const plan = data.plan ?? data, nodes = [], edges = [];
    for (const subject of (Array.isArray(plan.subjects) ? plan.subjects : []).slice(0, 30)) {
      const s = subject?.name;
      if (!s) continue;
      nodes.push(n(`subject:${key(s)}`, 'subject', s, {meta: {standardHours: subject.standard ?? null}}));
      for (const semester of [1, 2]) for (const unit of (subject.units?.[semester] ?? []).slice(0, 40)) {
        const u = unitNodes(s, unit?.name);
        if (!u.id) continue;
        nodes.push(...u.nodes.filter(node => node.node_type === 'unit').map(node => ({...node, stub: false, metadata: {semester, hours: unit.hours ?? null}}))); edges.push(...u.edges);
      }
    }
    for (const item of (Array.isArray(plan.days) ? plan.days : []).slice(0, 120)) {
      const d = day(item?.date);
      if (!d || !item?.name) continue;
      const id = `school_event:${d}:${key(item.name)}`;
      nodes.push(n(id, 'school_event', item.name, {summary: item.kind ?? null}), dateNode(d)); edges.push(e(id, 'on_date', `date:${d}`, '학사일정'));
    }
    return {uid: parts[1], nodes, edges};
  },
  async schoolCalendars({data}) {
    // Shared per school; attached to every teacher whose plan names this school would need a lookup. Kept as dates only.
    return null;
  },
  async moduleGuestbooks({parts, data, look}) {
    if (parts.length !== 2 || !data.classId) return null;
    const g = `guestbook:${parts[1]}`;
    return {uid: data.ownerUid || await look.classOwner(data.classId), nodes: [classNode(data.classId), n(g, 'guestbook', data.title || '방명록', {meta: {count: data.count ?? 0, pending: data.pendingCount ?? 0}})], edges: [e(g, 'for_class', `class:${data.classId}`, '학급 방명록')]};
  },
  async moduleVoices({parts, data, look}) {
    if (parts.length !== 2 || !data.classId) return null;
    const v = `voice:${parts[1]}`;
    return {uid: data.ownerUid || await look.classOwner(data.classId), nodes: [classNode(data.classId), n(v, 'voice', data.title || '목소리 설명', {meta: {recordings: (data.recordIds ?? []).length}})], edges: [e(v, 'for_class', `class:${data.classId}`, '학급 목소리 설명')]};
  },
  // A child's book is titled with the child's name, so books carry a fixed label.
  async classBooks({parts, data, look}) {
    if (parts.length !== 2 || !data.classId) return null;
    const b = `artbook:${parts[1]}`, child = data.kind === 'student', number = child ? await look.studentNumber(data.classId, data.studentId) : null;
    const nodes = [classNode(data.classId), n(b, 'artbook', child ? '아이 작품집' : '학급 문집', {ref: parts[1], summary: data.status ?? null, meta: {works: data.works ?? null, createdAt: day(data.createdAt)}})], edges = [e(b, 'for_class', `class:${data.classId}`, '문집')];
    if (Number.isInteger(number)) {const s = `student:${data.classId}:${String(number).padStart(2, '0')}`; nodes.push(stub(s, 'student', alias(number))); edges.push(e(b, 'related_to', s, '이 아이의 작품집'));}
    return {uid: data.ownerUid || await look.classOwner(data.classId), nodes, edges};
  },
  async classArtbooks({parts, data, look}) {
    if (parts.length !== 2 || !data.classId) return null;
    const a = `artbook:${parts[1]}`;
    return {uid: data.ownerUid || await look.classOwner(data.classId), nodes: [classNode(data.classId), n(a, 'artbook', data.title || '작품집', {summary: data.status ?? null})], edges: [e(a, 'for_class', `class:${data.classId}`, '학급 작품집')]};
  },
  async timetable({parts, data}) {
    if (parts[0] !== 'teacherWorkspaces') return null;
    const week = data.weekKey || parts[3], t = `timetable:${week}`, nodes = [n(t, 'timetable', `시간표 ${week}`, {meta: {slots: Array.isArray(data.slots) ? data.slots.length : 0}})], edges = [];
    const subjects = new Set((Array.isArray(data.slots) ? data.slots : []).map(slot => slot?.subject ?? slot?.name).filter(Boolean).map(value => cut(value, 30)));
    for (const s of [...subjects].slice(0, 20)) {nodes.push(stub(`subject:${key(s)}`, 'subject', s)); edges.push(e(t, 'covers', `subject:${key(s)}`, '시간표 교과'));}
    if (day(week)) {nodes.push(dateNode(day(week))); edges.push(e(t, 'on_date', `date:${day(week)}`, '시간표 주 시작'));}
    return {uid: parts[1], nodes, edges};
  },
  async speechRecords({data, look}) {
    if (!data.classId || !data.studentId) return null;
    const number = await look.studentNumber(data.classId, data.studentId);
    if (!Number.isInteger(number)) return null;
    const sNode = `student:${data.classId}:${String(number).padStart(2, '0')}`, v = `voice:speech:${data.classId}`;
    return {uid: data.ownerUid || await look.classOwner(data.classId), nodes: [stub(sNode, 'student', alias(number)), n(v, 'voice', '말하기 연습'), classNode(data.classId)],
      edges: [e(v, 'for_class', `class:${data.classId}`, '학급 말하기 연습'), e(sNode, 'practiced', v, '말하기 연습', {mode: data.mode ?? null, accuracy: data.accuracy ?? null, level: data.level ?? null, at: data.createdAt ?? null})]};
  },
  async files({parts, data}) {
    if (parts[0] !== 'teacherAttachments') return null;
    const a = `attachment:${parts[3]}`, d = day(data.createdAt);
    const nodes = [n(a, 'attachment', data.name || '첨부', {summary: data.kind ?? null, meta: {kind: data.kind ?? null, size: data.size ?? null, status: data.status ?? null}})], edges = [];
    if (d) {nodes.push(dateNode(d)); edges.push(e(a, 'on_date', `date:${d}`, '올린 날'));}
    return {uid: parts[1], nodes, edges};
  },
  async moduleArtbooks(ctx) {return RULES.classArtbooks(ctx);},
};

/** Which rule a path uses, or why it has none. 'unmapped' means: a new collection nobody put on the map yet. */
export function ruleFor(path) {
  const parts = path.split('/'), collection = parts[parts.length - 2];
  const scoped = `${collection}:${parts[0]}`;
  if (RULES[collection] && !NOT_ON_MAP.has(scoped)) return {collection, rule: RULES[collection], parts};
  if (NOT_ON_MAP.has(collection) || NOT_ON_MAP.has(scoped)) return {collection, rule: null, parts};
  return {collection, rule: null, parts, unmapped: true};
}
