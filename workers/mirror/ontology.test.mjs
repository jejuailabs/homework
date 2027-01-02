import test from 'node:test';
import assert from 'node:assert/strict';
import {RULES, ruleFor, NODE_TYPES, RELATIONS, NOT_ON_MAP} from './ontology.mjs';
import {checkGraph} from './ontology-writer.mjs';
import {SKIP} from './core.mjs';

const docs = {
  'classes/c1': {ownerUid: 't1', name: '6-1'},
  'classes/c1/students/s1': {number: 7, name: '김실명'},
  'classes/c1/students/s2': {number: 12, name: '이실명'},
  'assignments/a1': {classId: 'c1', ownerUid: 't1', title: '독후감', dueAt: '2026-01-01T00:00:00.000Z'},
  'cardClassSets/d1': {setId: 'set1', title: '영단어', classId: 'c1'},
  'participationBoards/b1': {classId: 'c1', ownerUid: 't1', title: '토론'},
};
const look = {
  doc: async path => docs[path] ?? null,
  roster: async () => [{id: 's1', number: 7}, {id: 's2', number: 12}],
  classOwner: async c => docs[`classes/${c}`]?.ownerUid ?? null,
  studentNumber: async (c, s) => docs[`classes/${c}/students/${s}`]?.number ?? null,
  studentAnywhere: async s => docs[`classes/c1/students/${s}`] ? {classId: 'c1', number: docs[`classes/c1/students/${s}`].number} : null,
  assignment: async id => docs[`assignments/${id}`] ?? null,
  submittedStudents: async () => new Set(['s1']),
};
const run = async (path, data) => {const {rule, parts} = ruleFor(path); return rule ? rule({path, parts, data, look}) : null;};
const text = value => JSON.stringify(value);

// One representative document per menu (ONTOLOGY_FULL_MAP.md 2장).
const samples = {
  'classes/c1': docs['classes/c1'],
  'classes/c1/students/s1': docs['classes/c1/students/s1'],
  'assignments/a1': docs['assignments/a1'],
  'submissions/x1': {assignmentId: 'a1', classId: 'c1', studentId: 's2', studentName: '이실명', text: '본문', submittedAt: '2026-01-02T00:00:00.000Z', reviewedAt: '2026-01-03T00:00:00.000Z'},
  'exhibitions/e1': {classId: 'c1', ownerUid: 't1', title: '봄 전시', linkedAssignmentId: 'a1'},
  'exhibitions/e1/artworks/w1': {classId: 'c1', studentId: 's1', studentNumber: 7, studentName: '김실명', status: 'approved'},
  'participationBoards/b1': docs['participationBoards/b1'],
  'participationBoards/b1/participants/p1': {authorStudentId: 's1', authorNumber: 7, authorName: '김실명', postCount: 2},
  'classes/c1/students/s1/readingBooks/r1': {title: '어린 왕자', author: '생텍쥐페리', status: 'finished'},
  'classes/c1/students/s1/dailyQuizScores/2026': {grade: 6, entries: {'2026-03-02': {correct: 3, total: 5}}},
  'classes/c1/lessonReviews/l1': {subject: '과학', unit: '날씨', title: '날씨 복습', concepts: ['습도'], ownerUid: 't1'},
  'classes/c1/students/s1/lessonReviewRuns/run1': {lessonId: 'l1', phase: 'done', pretest: {score: 2}, retest: {score: 4}},
  'classes/c1/students/s1/playgroundScores/2026': {games: 3, wins: 2, correct: 8, answered: 10},
  'classes/c1/pointGoals/g1': {title: '나무 심기', target: 100, raised: 30, donors: {s1: 10, s2: 20}},
  'cardSets/set1': {ownerUid: 't1', title: '영단어', type: 'word', cardCount: 20},
  'cardClassSets/d1': {...docs['cardClassSets/d1'], ownerUid: 't1'},
  'cardProgress/cp1': {distributionId: 'd1', classId: 'c1', studentId: 's1', ownerUid: 't1', attempts: 2, bestScore: 90},
  'classCanvases/cv1': {classId: 'c1', ownerUid: 't1', title: '모둠 그림'},
  'classPolls/po1': {classId: 'c1', ownerUid: 't1', title: '반 이름', sourceKind: 'board', sourceId: 'b1'},
  'speechRecords/sp1': {classId: 'c1', studentId: 's1', ownerUid: 't1', mode: 'read', accuracy: 0.9},
  'users/t1/neighborhoodPacks/n1': {title: '우리 동네', region: '제주시', grade: 3, unit: '고장의 모습', classId: 'c1'},
  'diaryShares/ds1': {recipientUid: 't1', classId: 'c1', studentId: 's1', vaultId: 'v'},
  'teacherWorkspaces/t1/calendar/ev1': {title: '학부모 상담', start: '2026-03-10', kind: 'event', classId: 'c1', sensitivity: 'normal'},
  'teacherWorkspaces/t1/timetable/w1': {weekKey: '2026-03-02', slots: [{subject: '국어'}, {subject: '수학'}]},
  'teacherWorkspaces/t1/lessons/2026-03-03': {date: '2026-03-03', entries: [{subject: '과학', unit: '날씨', period: 2}]},
  'teacherWorkspaces/t1/items/i1': {title: '생활기록부 점검', dueAt: '2026-03-20', tags: ['생기부'], sensitivity: 'normal'},
  'teacherWorkspaces/t1/officialDocs/o1': {title: '안전교육 실시 보고', sender: '교육청', deadlines: [{date: '2026-03-15', label: '보고', eventId: 'ev1'}]},
  'teacherAttachments/t1/files/f1': {name: '계획서.pdf', kind: 'pdf', size: 100, createdAt: '2026-03-01T00:00:00.000Z', text: '첨부 본문'},
  'teacherNotebooks/t1/entries/en1': {date: '2026-03-04', tags: ['수업 태도'], students: [{classId: 'c1', studentId: 's1'}], body: {cipher: 'x'}, sensitive: false},
  'teacherWorkspaces/t1/studentLogs/sl1': {studentId: 's1', date: '2026-03-05', kind: '행동', body: '본문'},
  'curriculumPlans/t1': {subjects: [{name: '과학', units: {1: [{name: '날씨', hours: 10}], 2: []}}], days: [{date: '2026-03-02', kind: 'event', name: '입학식'}]},
  'moduleGuestbooks/gb1': {classId: 'c1', ownerUid: 't1', title: '방명록', count: 3},
  'moduleVoices/mv1': {classId: 'c1', ownerUid: 't1', title: '작품 설명', recordIds: ['r']},
  'classArtbooks/ab1': {classId: 'c1', ownerUid: 't1', title: '작품집'},
  'rollingPapers/rp1': {classId: 'c1', ownerUid: 't1', title: '학년말 롤링페이퍼', template: 'tree', status: 'writing'},
  'coloringTasks/cl1': {classId: 'c1', ownerUid: 't1', title: '가을 나무', status: 'open', room: {id: 'x1', title: '가을 전시'}},
};

test('every menu sample maps to a valid, pseudonymous graph for the right teacher', async () => {
  for (const [path, data] of Object.entries(samples)) {
    const result = await run(path, data);
    assert.ok(result, `${path} produced nothing`);
    assert.equal(result.uid, 't1', path);
    assert.ok(result.nodes.length, path);
    for (const node of result.nodes) assert.ok(NODE_TYPES.includes(node.node_type), `${path}: ${node.node_type}`);
    for (const edge of result.edges) assert.ok(RELATIONS.includes(edge.relation), `${path}: ${edge.relation}`);
    assert.equal(checkGraph(result).edges.length, result.edges.length, `${path}: edge to a missing node`);
    assert.doesNotMatch(text(result), /김실명|이실명|본문|cipher/, `${path} leaked a name or body text`);
  }
});

test('students appear only as "학생 NN"', async () => {
  const result = await run('classes/c1/students/s1', docs['classes/c1/students/s1']);
  assert.equal(result.nodes.find(node => node.node_type === 'student').label_masked, '학생 07');
});

test('past-due homework gives a missed link to students without a submission only', async () => {
  const result = await run('assignments/a1', docs['assignments/a1']);
  const missed = result.edges.filter(edge => edge.relation === 'missed').map(edge => edge.from_node);
  assert.deepEqual(missed, ['student:c1:12']);
});

test('a late submission is "late" and clears the missed link', async () => {
  const result = await run('submissions/x1', samples['submissions/x1']);
  assert.ok(result.edges.some(edge => edge.relation === 'late' && edge.from_node === 'student:c1:12'));
  assert.ok(result.edges.some(edge => edge.relation === 'reviewed'));
  assert.deepEqual(result.clear, [{from_node: 'student:c1:12', relation: 'missed', to_node: 'assignment:a1'}]);
});

test('sensitive notebook entries, calendar events and work items never enter the map', async () => {
  assert.equal(await run('teacherNotebooks/t1/entries/en2', {...samples['teacherNotebooks/t1/entries/en1'], sensitive: true}), null);
  assert.equal(await run('teacherWorkspaces/t1/calendar/ev2', {...samples['teacherWorkspaces/t1/calendar/ev1'], sensitivity: 'sensitive'}), null);
  assert.equal(await run('teacherWorkspaces/t1/items/i2', {...samples['teacherWorkspaces/t1/items/i1'], sensitivity: 'sensitive'}), null);
});

test('guestbook and diary entries are not notebook observations', async () => {
  assert.equal(await run('moduleGuestbooks/gb1/entries/x', {text: '안녕', authorName: '김실명'}), null);
  assert.equal(await run('personalDiaries/v/entries/x', {body: '비밀'}), null);
});

test('curriculum hub: lessons, reviews, neighborhood packs and the plan share one unit node', async () => {
  const unitOf = async path => (await run(path, samples[path])).nodes.filter(node => node.node_type === 'unit').map(node => node.id);
  const plan = await unitOf('curriculumPlans/t1'), lesson = await unitOf('teacherWorkspaces/t1/lessons/2026-03-03'), review = await unitOf('classes/c1/lessonReviews/l1');
  assert.deepEqual(plan, lesson); assert.deepEqual(plan, review);
});

test('no collection is silently dropped: every name is ruled, excluded on purpose, or reported as unmapped', () => {
  for (const name of Object.keys(RULES)) assert.equal(ruleFor(`${name}/x`).unmapped, undefined);
  for (const name of NOT_ON_MAP) if (!name.includes(':')) assert.equal(ruleFor(`${name}/x`).rule, null);
  assert.equal(ruleFor('brandNewMenu/x').unmapped, true);
  for (const name of SKIP) assert.ok(!RULES[name], `${name} is both skipped and ruled`);
});

test('low scores become "weak at" links; good scores do not', async () => {
  const review = await run('classes/c1/students/s1/lessonReviewRuns/r9', {lessonId: 'l1', retest: {q1: {correct: false}, q2: {correct: false}, q3: {correct: true}}});
  assert.ok(review.edges.some(edge => edge.relation === 'weak_at' && edge.to_node === 'review:l1' && edge.metadata.score === 33));
  const cards = await run('cardProgress/cp9', {distributionId: 'd1', classId: 'c1', studentId: 's1', attempts: 1, latestScore: 90});
  assert.ok(!cards.edges.some(edge => edge.relation === 'weak_at'));
  const play = await run('classes/c1/students/s1/playgroundScores/y', {correct: 3, answered: 12});
  assert.ok(play.edges.some(edge => edge.relation === 'weak_at'));
  const quiz = await run('classes/c1/students/s1/dailyQuizScores/2026', {grade: 3, entries: {'2026-10-27_math': {date: '2026-10-27', correct: 8}, '2026-10-28_math': {date: '2026-10-28', correct: 6}}});
  assert.equal(quiz.edges.find(edge => edge.relation === 'quiz_scored').metadata.avg_math, 7);
});

test('a room carries its hashtags without children’s names, and is linked to every homework that hangs in it', async () => {
  const named = {...look, names: async () => ['김실명', '실명']}, {rule, parts} = ruleFor('exhibitions/e1');
  const got = await rule({path: 'exhibitions/e1', parts, look: named, data: {classId: 'c1', ownerUid: 't1', title: '1학기 모음', linkedAssignmentId: 'a1', linkedAssignmentIds: ['a1', 'a2', null], tags: ['수학', '김실명작품', '5월']}});
  assert.deepEqual(got.nodes[0].metadata.tags, ['수학', '5월']);
  assert.deepEqual(got.edges.filter(edge => edge.relation === 'shown_in').map(edge => edge.from_node), ['assignment:a1', 'assignment:a2']);
});
test('a class book is on the map; a child’s book never carries the child’s name', async () => {
  const child = await run('classBooks/b1', {ownerUid: 't1', classId: 'c1', kind: 'student', studentId: 's1', title: '김실명의 작품집', status: 'ready', works: 12, createdAt: '2026-12-23T00:00:00Z'});
  assert.equal(text(child).includes('실명'), false); assert(child.edges.some(edge => edge.to_node === 'student:c1:07')); assert.equal(child.nodes[1].node_type, 'artbook');
  assert.equal((await run('classBooks/b2', {ownerUid: 't1', classId: 'c1', kind: 'class', title: '우리 책'})).nodes[1].label_masked, '학급 문집');
  for (const path of ['classBookPicks/c1', 'classBookAdded/n1']) assert.equal(ruleFor(path).unmapped, undefined);
});
