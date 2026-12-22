import 'server-only';
import {db} from '@/lib/server/admin';
import {dashboardFor} from '@/lib/server/teacher-dashboard';
import {teacherStorage} from '@/lib/server/teacher-storage';
import {pointBalance} from '@/lib/server/points-policy';
import {formatStorage} from '@/lib/storage-plan';
import {loadQuizRange} from '@/modules/daily-quiz/server';
import {quizCalendar} from '@/modules/daily-quiz/curriculum';
import {quizAddDays, quizWeekStart, seoulQuizDate} from '@/modules/daily-quiz/engine';
import {quizModes} from '@/modules/daily-quiz/types';
import {rankings} from '@/modules/playground/server';
import {playDate, weekStart} from '@/modules/playground/engine';
import {listCalendar} from '@/modules/teacher-workspace/server';
import {archiveRows} from '@/lib/server/exhibition-archive';
import {filterArchive, tagCounts} from '@/lib/exhibition-tags';
import {artworkToday} from '@/lib/exhibition-metadata';
import {readingProfile} from '@/modules/speech-studio/scoring';
import {publicProgress} from '@/lib/server/cards-policy';
import {cardAfterDue} from '@/lib/cards-logic';
import {cardEstimateMinutes} from '@/lib/cards-load';
import {cardSetUnfinished} from '@/lib/cards-summary';
import {orderWithPlan} from '@/lib/cards-class-plan';
import {classSettingsRef, readClassSettings} from '@/lib/server/cards-class-settings';
import {cardShareCounts} from '@/lib/server/cards-shares';
import {cardSharingCounts} from '@/lib/server/cards-sharing';
import {cardNoteCounts} from '@/lib/server/cards-notes';
import {cardsMenuVisible} from '@/lib/menu-visibility';
import {ARTWORK_FEEDBACK_FILTERS, BerryError, alias, artworkFeedback, maskNames, safeId, seoulTime} from './policy';
import {classCardProgress} from './card-progress';
import {PACK_LINK, filterPacks, packDetail, packSummary} from './neighborhood-packs';
import {dictionaryInfo} from './dictionary-info';
import {readSettings} from '@/modules/reading-log/policy';
import type {BearerContext, McpTool} from './types';

/**
 * "우리 반 활동 현황" (classroom:read): summaries of every ourclass menu so Berry can answer like a dashboard.
 * Students appear only as "학생 07"; free text is name-masked; secret diaries, photos, voices, board locations and
 * sensitive notebook records never leave. Scores and ranks are ourclass's own records, passed on as they are.
 */
type Data = Record<string, any>;
type Student = {id: string; number: number; name: string};
const LIST = 30;
const cls = {type: 'string', description: 'list_classes의 학급 id'};

export const CLASSROOM_TOOLS: McpTool[] = [
  {name: 'get_catalog', scope: 'classroom:read', description: '모두의 교실 핵심 분류표(트리): 메뉴마다 한 줄 설명(what)·주소(link)·부르는 말(words)과, 그 메뉴를 열 때만 읽는 안내(guide)·지표·도구·민감도·읽기 비용, 그리고 모든 메뉴에 걸친 원칙(rules). 계획을 세울 때 먼저 메뉴를 고르고 그 메뉴의 안내와 도구만 봅니다. tree=true로 부르면 이 트리 형식으로, 아니면 같은 내용을 한 장으로 편 예전 형식으로 돌려줍니다. known_version이 같으면 unchanged만 돌려줍니다.', inputSchema: {type: 'object', properties: {known_version: {type: 'string'}, tree: {type: 'boolean', description: '트리 형식으로 받기'}}, additionalProperties: false}},
  {name: 'get_signals', scope: 'classroom:read', description: '모든 메뉴의 지금 숫자만 돌려줍니다: 학급별 미제출·검사 대기·마감 지남·다시 하기, 오늘·내일 퀴즈 범위 설정 여부, 진행 중 말놀이터 방, 복습 초안 수, 전시·보드 승인 대기, 저장 공간 단계, 받은 Kids Daily 공유 수, 오늘 일정 수. "지금 어때?"에 먼저 씁니다.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
  {name: 'get_storage', scope: 'classroom:read', description: '선생님 저장 공간: 전체 용량·사용량·남은 양, 항목별 사용량(숙제 영상·사진·전시·참고 자료·보드·업무 공간), 경고 단계, 이번 이용 기간 종료일.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
  {name: 'list_exhibitions', scope: 'classroom:read', description: '작품전시 전시실 목록: 상태(준비·열림·마감), 작품 수, 승인 대기 작품 수, QR 관람 허용, 숙제 연동 여부.', inputSchema: {type: 'object', properties: {class_id: cls}, additionalProperties: false}},
  {name: 'search_exhibitions', scope: 'classroom:read', description: '전시 보관함 검색: 선생님의 모든 전시실을 주제 해시태그·기간·학급·들어온 길(직접 올림/숙제 연동)로 찾습니다. 작품전시 > 보관함 메뉴와 같은 조건입니다. "4월쯤"처럼 흐린 기간은 앞뒤 한 달을 넓혀 from·to로 줍니다. query는 제목·소개·태그의 낱말, tags는 꼭 붙어 있어야 할 태그입니다. 답할 때 전시마다 [전시 이름](link)을 그대로 넣으면 채팅창에 배너로 보이고, 결과가 많으면 [보관함에서 모두 보기](archive_link)도 넣습니다.', inputSchema: {type: 'object', properties: {query: {type: 'string', description: '제목·소개·태그 낱말(띄어쓰기로 여러 개)'}, tags: {type: 'array', items: {type: 'string'}, maxItems: 5}, from: {type: 'string', description: 'YYYY-MM 또는 YYYY-MM-DD'}, to: {type: 'string', description: 'YYYY-MM 또는 YYYY-MM-DD'}, class_id: cls, source: {type: 'string', enum: ['direct', 'homework']}}, additionalProperties: false}},
  {name: 'get_artwork_feedback', scope: 'classroom:read', description: '전시 작품마다 선생님이 남긴 한마디(피드백 글)를 읽습니다. 전시실 하나(exhibition_id)나 학급 전체(class_id) 중 하나는 꼭 줍니다. student_number로 한 학생만, feedback으로 한마디가 있는 작품(with, 기본)·없는 작품(without)·모두(all)를 고릅니다. 작품마다 전시실·제목·학생 가명·상태(pending 승인 대기·approved 승인·revision 다시 하기)·작품 날짜·검토 시각과 artwork_id를 줍니다. 한마디를 새로 쓰거나 고칠 때는 여기서 찾은 exhibition_id·artwork_id로 manage_exhibition edit_artwork를 씁니다. 개수는 counts 값을 그대로 말합니다. 숙제 검사에 남긴 피드백은 get_student_homework로 읽습니다. 작품 사진·영상·소리는 읽지 않습니다.', inputSchema: {type: 'object', properties: {exhibition_id: {type: 'string', description: 'list_exhibitions·search_exhibitions의 전시실 id'}, class_id: cls, student_number: {type: 'integer', minimum: 1, maximum: 999}, feedback: {type: 'string', enum: [...ARTWORK_FEEDBACK_FILTERS]}}, additionalProperties: false}},
  {name: 'list_boards', scope: 'classroom:read', description: '참여보드 목록: 상태(열림·마감·보관), 게시물·참여자 수, 승인 대기 게시물 수, 숙제 연동 여부.', inputSchema: {type: 'object', properties: {class_id: cls}, additionalProperties: false}},
  {name: 'get_moderation_queue', scope: 'classroom:read', description: '선생님 승인을 기다리는 전시 작품과 보드 게시물 목록(제목·학생 가명·올린 시각).', inputSchema: {type: 'object', properties: {class_id: cls}, additionalProperties: false}},
  {name: 'get_reading_status', scope: 'classroom:read', description: '독서기록장: 켜기 설정(책장·베리 대화·가족 QR), 학생별 읽는 중·완독 권수·기록 수·마지막 기록일, 가족 공개 승인 대기, 확인 안 한 대화 알림 수. 학생은 가명. 아이의 기록 본문·학생용 독서 베리 대화는 주지 않는다(선생님이 독서기록장 화면에서 본다). 켜기·공개 승인도 화면에서 한다. 독서기록 숙제는 create_assignment의 submission_type reading.', inputSchema: {type: 'object', properties: {class_id: cls}, required: ['class_id'], additionalProperties: false}},
  {name: 'get_quiz_status', scope: 'classroom:read', description: '데일리 Quiz: 오늘·내일 범위 설정 여부, 오늘 학생별 완료(영어·수학·복습), 이번 주 맞힌 문제 수. 학생은 가명.', inputSchema: {type: 'object', properties: {class_id: cls}, required: ['class_id'], additionalProperties: false}},
  {name: 'get_review_status', scope: 'classroom:read', description: '복습하기: 최근 복습 목록(초안·발행·숨김)과 발행된 복습마다 참여한 학생 수.', inputSchema: {type: 'object', properties: {class_id: cls}, required: ['class_id'], additionalProperties: false}},
  {name: 'get_playground_status', scope: 'classroom:read', description: '말놀이터: 켜짐 여부와 설정, 이번 주 혼자하기·대결·꾸준함 순위(가명, 모두의 교실 기록 그대로), 진행 중인 실시간 방.', inputSchema: {type: 'object', properties: {class_id: cls}, required: ['class_id'], additionalProperties: false}},
  {name: 'get_points', scope: 'classroom:read', description: '보말(포인트): 학급 설정과 학생별 잔액·누적 적립(가명), 보말 기부 목표(goals: 보상·목표·모인 보말·상태·마감·기부 학생 가명과 금액).', inputSchema: {type: 'object', properties: {class_id: cls}, required: ['class_id'], additionalProperties: false}},
  {name: 'list_card_sets', scope: 'classroom:read', description: '카드놀이: 학급에 배부한 카드 세트(제목·마감·마감 후 처리·진행 중 여부·대상 학생 수·전체 학생 배부 여부·필수 학습량·목표 점수·학생 한 명 예상 분 minutes)와 최근 진행 중인 세트의 학습 진도(마친 학생 수, 안 끝낸 학생은 학생 07처럼 가명, 지각 학생 수, 목표 달성 수, 평균 최고 점수, 많이 틀린 단어, 평균 숙련도 %, 오늘 날짜 복습이 남은 학생 수·카드 수). 선생님이 정한 순서(order), 학생에게 숨긴 줄(hidden_from_students), 강조(highlight), 줄 사이 차시 메모(memos)도 준다. 연습문제 세트는 drill: true(필수 학습 없음, 테스트만), 학습 일정의 학습할 날(plan_date), 다른 반에서 옮겨 온 배부는 carried_from(원래 반 이름)도 준다. 목록 호출에는 동료 공유 수 sharing(공유한 폴더·동료 수·공유 세트·복사해 온 세트)과 반마다 쪽지 notes(켜짐·안 읽은 학생 쪽지 수, 글 없음)도 있다. 진도를 읽는 세트에는 parent_links(열린 학부모 링크 수 active·열린 적 있는 수 opened)와 progress.bomal_given(카드놀이 보말을 받은 학생 수 study·goal)도 수로만 준다. 오래되었거나 멈춘 배부는 progress가 null이니 distribution_id로 하나만 다시 부른다.', inputSchema: {type: 'object', properties: {class_id: cls, distribution_id: {type: 'string', description: 'list_card_sets의 id. 이 배부 하나만 진도까지 본다'}}, additionalProperties: false}},
  {name: 'find_base_vocab', scope: 'classroom:read', description: '카드놀이 기본 어휘(2022 개정 영어과 교육과정 3,000개, 초등 권장 800) 찾기. 낱말·뜻으로 찾거나 범위(level)·알파벳(from·to)으로 고른 단어와 뜻(AI 초안, 교사 검토 권장), 맞은 수. 세트 만들기는 선생님이 카드놀이 화면에서 합니다.', inputSchema: {type: 'object', properties: {query: {type: 'string', description: '영어 낱말 일부 또는 한국어 뜻'}, level: {type: 'string', enum: ['elementary', 'secondary', 'all'], description: 'elementary=초등 권장 800, secondary=중고 2,200, all=전체(기본)'}, from: {type: 'string', description: '시작 알파벳 a~z'}, to: {type: 'string', description: '끝 알파벳 a~z'}, limit: {type: 'integer', minimum: 1, maximum: 60}}, additionalProperties: false}},
  {name: 'get_speech', scope: 'classroom:read', description: '말하기·읽기 스튜디오: 학생별(가명) 읽기 정확도·추세·실수·다음 책 수준. 말한 글·녹음은 제외.', inputSchema: {type: 'object', properties: {class_id: cls}, required: ['class_id'], additionalProperties: false}},
  {name: 'list_class_tools', scope: 'classroom:read', description: 'Tools에서 쓰는 우리 반 캔버스와 투표(상태·마감·참여 수).', inputSchema: {type: 'object', properties: {class_id: cls}, additionalProperties: false}},
  {name: 'get_dictionary_info', scope: 'classroom:read', description: 'Tools > 국어사전의 연결 상태와 사용 안내만 읽습니다. 정확히·포함 검색, 뜻·품사·원어·출처, 난이도·3단계 해설과 기기·AI 읽어주기를 안내합니다. 검색이나 음성 API를 호출하지 않고 기기 단어장·최근 검색어도 읽지 않습니다.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
  {name: 'list_neighborhood_packs', scope: 'classroom:read', description: 'Tools > 우리 동네 탐험에 저장한 수업 자료 목록: 제목·지역·학년·단원·연결 학급·저장한 날·AI 약도 여부, 최신순. 학급·기간(from·to)·낱말(제목·지역·단원)로 찾습니다. "지난달쯤"처럼 흐린 기간은 앞뒤 한 달을 넓혀 줍니다. 장소·출처는 get_neighborhood_pack으로 읽습니다.', inputSchema: {type: 'object', properties: {query: {type: 'string', description: '제목·지역·단원 낱말(띄어쓰기로 여러 개)'}, from: {type: 'string', description: 'YYYY-MM 또는 YYYY-MM-DD'}, to: {type: 'string', description: 'YYYY-MM 또는 YYYY-MM-DD'}, class_id: cls}, additionalProperties: false}},
  {name: 'get_neighborhood_pack', scope: 'classroom:read', description: '우리 동네 탐험 자료 하나: 고른 수업 장소(이름·종류·분류·설명·교사 확인 여부, 최대 12곳), 약도 제목과 큰길, 지도 출처·기준일, 참고 자료 목록, 브리핑 앞부분. 좌표·도로 같은 지도 원본은 내보내지 않으니 지도는 링크로 열어 보게 합니다.', inputSchema: {type: 'object', properties: {pack_id: {type: 'string', description: 'list_neighborhood_packs의 자료 id'}}, required: ['pack_id'], additionalProperties: false}},
];


async function ownedClasses(uid: string) {
  const snap = await db().collection('classes').where('ownerUid', '==', uid).select('name', 'grade', 'year', 'studentCount', 'adminStatus', 'pointSettings').get();
  return snap.docs.filter(doc => doc.data().adminStatus !== 'archived').map(doc => ({id: doc.id, ...doc.data()} as Data));
}
async function ownedClass(uid: string, classId: unknown) {
  const doc = await db().doc(`classes/${safeId(classId, '학급')}`).get();
  if (!doc.exists || doc.data()!.ownerUid !== uid) throw new BerryError('이 학급을 찾을 수 없어요.', 404, 'not_found');
  return {id: doc.id, ...doc.data()} as Data;
}
async function roster(classId: string): Promise<Student[]> {
  const snap = await db().collection(`classes/${classId}/students`).select('number', 'name', 'disabled').get();
  return snap.docs.filter(doc => !doc.data().disabled).map(doc => ({id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? '')})).sort((a, b) => a.number - b.number);
}
const label = (students: Student[], studentId: unknown) => {const s = students.find(row => row.id === studentId); return s ? alias(s.number) : '학생';};
const count = async (query: FirebaseFirestore.Query) => (await query.count().get()).data().count;
const seoulToday = () => seoulQuizDate();

async function exhibitionsOf(uid: string, classId?: string) {
  const base = db().collection('exhibitions').where(classId ? 'classId' : 'ownerUid', '==', classId ?? uid);
  const docs = (await base.select('classId', 'className', 'title', 'status', 'artworkCount', 'approvedCount', 'publicSharingEnabled', 'linkedAssignmentId', 'updatedAt', 'ownerUid').get()).docs.filter(doc => doc.data().ownerUid === uid);
  return Promise.all(docs.map(async doc => {
    const value = doc.data(), pending = value.status === 'open' || value.status === 'draft' ? await count(doc.ref.collection('artworks').where('status', '==', 'pending')) : 0;
    return {id: doc.id, class: value.className, title: value.title, status: value.status, artworks: value.artworkCount ?? 0, approved: value.approvedCount ?? 0, pending_artworks: pending, qr_open: value.publicSharingEnabled === true, homework_linked: !!value.linkedAssignmentId, updated_at: value.updatedAt, link: `/teacher/exhibitions?exhibition=${doc.id}`};
  }));
}
/** Same rows and filter as the 보관함 menu; links open the room or the archive with the same filter. */
async function searchExhibitions(ctx: BearerContext, args: Data) {
  const classId = args.class_id === undefined ? '' : (await ownedClass(ctx.uid, args.class_id)).id;
  const tags = Array.isArray(args.tags) ? args.tags.slice(0, 5).map(String) : [];
  const filter = {q: String(args.query ?? '').slice(0, 100), tags, from: String(args.from ?? ''), to: String(args.to ?? ''), classId, source: args.source === 'direct' || args.source === 'homework' ? args.source : ''} as const;
  const found = filterArchive(await archiveRows(ctx.uid), filter);
  const query = new URLSearchParams({archive: '1'});
  for (const [key, value] of [['q', filter.q], ['tags', tags.join(',')], ['from', filter.from], ['to', filter.to], ['classId', classId], ['source', filter.source]]) if (value) query.set(key, value);
  // Titles and tags are the teacher's words but may hold a child's name: mask with each room's own roster.
  const shown = found.slice(0, LIST), rosters = new Map(await Promise.all([...new Set(shown.map(row => row.classId))].map(async id => [id, await roster(id)] as const)));
  const masked = (row: typeof shown[number], value: string) => maskNames(value, rosters.get(row.classId) ?? []);
  return {
    count: found.length, top_tags: tagCounts(found, 10).filter(item => !shown.some(row => masked(row, item.tag) !== item.tag)), archive_link: `/teacher/exhibitions?${query}`,
    exhibitions: shown.map(row => ({id: row.id, title: masked(row, row.title), class: row.className, opened_on: artworkToday(new Date(row.createdAt)), status: row.status, tags: row.tags.filter(tag => masked(row, tag) === tag), source: row.source, artworks: row.approvedCount, link: `/teacher/exhibitions?exhibition=${row.id}`})),
  };
}
async function boardsOf(uid: string, classId?: string) {
  const docs = (await db().collection('participationBoards').where(classId ? 'classId' : 'ownerUid', '==', classId ?? uid).select('classId', 'className', 'title', 'status', 'postCount', 'participantCount', 'moderation', 'linkedAssignmentId', 'updatedAt', 'ownerUid').get()).docs.filter(doc => doc.data().ownerUid === uid);
  return Promise.all(docs.map(async doc => {
    const value = doc.data(), pending = value.status !== 'archived' && value.moderation ? await count(doc.ref.collection('posts').where('status', '==', 'pending')) : 0;
    return {id: doc.id, class: value.className, title: value.title, status: value.status, posts: value.postCount ?? 0, participants: value.participantCount ?? 0, moderation: value.moderation === true, pending_posts: pending, homework_linked: !!value.linkedAssignmentId, updated_at: value.updatedAt, link: `/teacher/boards?classId=${value.classId}&board=${doc.id}`};
  }));
}
async function quizRanges(classValue: Data) {
  const grade = Number(classValue.grade);
  if (!Number.isInteger(grade) || grade < 1 || grade > 6) return {today: null, tomorrow: null, note: '학급 학년이 1~6학년일 때만 Quiz를 써요.'};
  const today = seoulToday(), tomorrow = quizAddDays(today, 1);
  const [a, b] = await Promise.all([loadQuizRange(classValue.id, {grade, semester: quizCalendar(today).semester, date: today}), loadQuizRange(classValue.id, {grade, semester: quizCalendar(tomorrow).semester, date: tomorrow})]);
  return {today: !!a, tomorrow: !!b};
}
async function liveRooms(classId: string) {
  const rooms = await db().collection('playRooms').where('classId', '==', classId).limit(20).get();
  const open = rooms.docs.map(doc => doc.data()).filter(room => (room.expiresAtMs ?? 0) > Date.now() && room.status !== 'finished');
  const students = open.some(room => room.cards) ? await roster(classId) : [];
  return open.map(room => ({mode: room.mode, status: room.status, players: Array.isArray(room.players) ? room.players.length : 0, ...(room.cards ? {card_set: maskNames(String(room.cards.title ?? ''), students)} : {}), ...(Array.isArray(room.classIds) && room.classIds.length > 1 ? {versus_classes: room.classNames ?? room.classIds.length} : {}), ...(room.cards?.answer === 'typed' ? {first_to_type: true} : {})}));
}

async function signals(ctx: BearerContext) {
  const classes = await ownedClasses(ctx.uid), today = seoulToday();
  const [dashboard, storage, exhibitions, boards, diaries, calendar] = await Promise.all([
    dashboardFor({uid: ctx.uid, role: ctx.role}), teacherStorage(ctx.uid, 60_000), exhibitionsOf(ctx.uid), boardsOf(ctx.uid),
    count(db().collection('diaryShares').where('recipientUid', '==', ctx.uid)).catch(() => null),
    listCalendar(ctx.uid, today, today, {deadlines: false, maxDays: 1}).catch(() => ({events: []})),
  ]);
  const assignments = (dashboard.assignments ?? []) as Data[];
  const perClass = await Promise.all(classes.slice(0, 20).map(async value => {
    const tasks = assignments.filter(task => task.classId === value.id);
    const [quiz, rooms, drafts] = await Promise.all([quizRanges(value).catch(() => null), liveRooms(value.id).catch(() => []), count(db().collection(`classes/${value.id}/lessonReviews`).where('status', '==', 'draft')).catch(() => 0)]);
    const sum = (key: string) => tasks.reduce((total, task) => total + (Number(task[key]) || 0), 0);
    return {id: value.id, name: value.name, missing: sum('pending'), waiting_review: sum('submitted'), overdue_missing: sum('overdue'), revision: sum('revision'), quiz_today_set: quiz?.today ?? null, quiz_tomorrow_set: quiz?.tomorrow ?? null, live_rooms: rooms.length, review_drafts: drafts};
  }));
  return {
    date: today,
    storage: {percent: Math.round(storage.usedBytes / Math.max(1, storage.quotaBytes) * 100), level: storage.level, days_left: storage.daysLeft},
    classes: perClass,
    exhibitions: {open: exhibitions.filter(row => row.status === 'open').length, pending_artworks: exhibitions.reduce((sum, row) => sum + row.pending_artworks, 0)},
    boards: {open: boards.filter(row => row.status === 'open').length, pending_posts: boards.reduce((sum, row) => sum + row.pending_posts, 0)},
    kids_daily_shared: diaries, today_events: calendar.events.length,
  };
}

export function menuFlags() {
  const tools = (process.env.TOOLS_DISABLED ?? '').split(',').map(value => value.trim()).filter(Boolean);
  return {
    homework: true, exhibitions: true, boards: true, quiz: true, lesson_review: true,
    playground: process.env.PLAYGROUND_DISABLED !== 'true', playground_live: process.env.PLAYGROUND_DISABLED !== 'true' && process.env.PLAYGROUND_LIVE_DISABLED !== 'true',
    kids_daily: process.env.MY_SPACE_DISABLED !== 'true', tools: true, tools_disabled: tools, dictionary: !tools.includes('dictionary'), points: true,
    cards: cardsMenuVisible, notebook: process.env.TEACHER_NOTEBOOK_DISABLED !== 'true', workspace: process.env.TEACHER_WORKSPACE_DISABLED !== 'true',
    curriculum: process.env.CURRICULUM_DISABLED !== 'true',
  };
}

async function readingStatus(ctx: BearerContext, classId: unknown) {
  const value = await ownedClass(ctx.uid, classId), students = await roster(value.id);
  const settings = readSettings((await db().doc(`classes/${value.id}`).get()).data()?.readingLog);
  let pending = 0;
  const rows = await Promise.all(students.slice(0, 60).map(async student => {
    const books = (await db().collection(`classes/${value.id}/students/${student.id}/readingBooks`).limit(300).get()).docs.map(doc => doc.data());
    pending += books.filter(book => book.exhibit?.state === 'pending').length;
    const last = books.map(book => String(book.lastWrittenAt || '')).sort().at(-1) || null;
    return {student: alias(student.number), reading: books.filter(book => book.status === 'reading').length, done: books.filter(book => book.status === 'done').length, entries: books.reduce((sum, book) => sum + (Number(book.entryCount) || 0), 0), last_written: last ? last.slice(0, 10) : null};
  }));
  const alerts = await db().collection(`classes/${value.id}/readingAlerts`).where('seen', '==', false).count().get();
  return {class: value.name, link: '/teacher/reading', shelf_on: settings.enabled, berry_on: settings.berry, family_qr_on: settings.share, berry_daily_limit: settings.berryDailyLimit,
    students: rows, waiting_approval: pending, unseen_alerts: alerts.data().count, not_started: rows.filter(row => !row.reading && !row.done).length};
}

async function quizStatus(ctx: BearerContext, classId: unknown) {
  const value = await ownedClass(ctx.uid, classId), students = await roster(value.id), today = seoulToday(), week = quizWeekStart(today);
  const ranges = await quizRanges(value);
  const year = String(quizCalendar(today).schoolYear);
  const rows = await Promise.all(students.slice(0, 60).map(async student => {
    const pupil = db().doc(`classes/${value.id}/students/${student.id}`);
    const [sessions, score] = await Promise.all([db().getAll(...quizModes.map(mode => pupil.collection('dailyQuizYears').doc(year).collection('sessions').doc(`${today}_${mode}`))), pupil.collection('dailyQuizScores').doc(week).get()]);
    const entries = Object.values(score.data()?.entries ?? {}) as {correct?: number}[];
    return {student: alias(student.number), done_today: sessions.filter(doc => doc.data()?.completed).map(doc => doc.data()!.mode), week_correct: entries.reduce((sum, row) => sum + (row.correct ?? 0), 0)};
  }));
  return {class: value.name, link: '/teacher/daily-quiz', date: today, range_set: ranges, students: rows, completed_all_today: rows.filter(row => row.done_today.length === quizModes.length).length, total: rows.length};
}

async function reviewStatus(ctx: BearerContext, classId: unknown) {
  const value = await ownedClass(ctx.uid, classId), students = await roster(value.id);
  const lessons = (await db().collection(`classes/${value.id}/lessonReviews`).where('ownerUid', '==', ctx.uid).limit(200).get()).docs.map(doc => ({id: doc.id, ...doc.data()} as Data))
    .sort((a, b) => String(b.publishedAt ?? b.createdAt).localeCompare(String(a.publishedAt ?? a.createdAt))).slice(0, 10);
  const rows = await Promise.all(lessons.map(async lesson => {
    const runs = lesson.status === 'published' && students.length ? await db().getAll(...students.map(student => db().doc(`classes/${value.id}/students/${student.id}/lessonReviewRuns/${lesson.id}`))) : [];
    return {id: lesson.id, title: maskNames(String(lesson.title ?? ''), students), subject: lesson.subject, status: lesson.status, published_at: lesson.publishedAt ?? null, joined: runs.filter(doc => doc.exists).length, students: students.length};
  }));
  return {class: value.name, link: '/teacher/lesson-review', reviews: rows, drafts: rows.filter(row => row.status === 'draft').length};
}

async function playgroundStatus(ctx: BearerContext, classId: unknown) {
  const value = await ownedClass(ctx.uid, classId), students = await roster(value.id), week = weekStart(playDate());
  const [settings, ranks, rooms] = await Promise.all([db().doc(`classes/${value.id}/settings/playground`).get(), rankings(value.id, week), liveRooms(value.id)]);
  const top = (rows: {id: string; score: number; rank?: number}[]) => rows.slice(0, 10).map(row => ({student: label(students, row.id), score: row.score, rank: row.rank ?? null}));
  const s = settings.data() ?? {};
  return {class: value.name, link: '/teacher/playground', week, enabled: s.enabled !== false && process.env.PLAYGROUND_DISABLED !== 'true', settings: {duels: s.allowDuels ?? null, rankings_shown: s.showRankings ?? null, rewards: s.rewardsEnabled ?? null}, rankings: {solo: top(ranks.solo), duel: top(ranks.duel), steady: top(ranks.steady)}, live_rooms: rooms};
}

async function points(ctx: BearerContext, classId: unknown) {
  const value = await ownedClass(ctx.uid, classId);
  const pupils = (await db().collection(`classes/${value.id}/students`).select('number', 'disabled', 'points', 'pointsEarnedTotal').get()).docs.filter(doc => !doc.data().disabled);
  const rows = pupils.map(doc => ({student: alias(Number(doc.data().number) || 0), balance: pointBalance(doc.data().points), earned_total: Number(doc.data().pointsEarnedTotal) || 0})).sort((a, b) => a.student.localeCompare(b.student));
  const goalSnap = await db().collection(`classes/${value.id}/pointGoals`).orderBy('createdAt', 'desc').limit(20).get();
  const goals = goalSnap.docs.map(doc => {const goal = doc.data(), donors = Object.values((goal.donors ?? {}) as Record<string, {number?: number; amount?: number}>); return {reward: String(goal.title ?? ''), target: Number(goal.target) || 0, raised: Number(goal.raised) || 0, status: String(goal.status ?? 'open'), due_at: goal.dueAt ?? null, donors: donors.map(donor => ({student: alias(Number(donor.number) || 0), amount: Number(donor.amount) || 0})).sort((a, b) => b.amount - a.amount)};});
  return {class: value.name, link: `/teacher/points?classId=${value.id}`, enabled: value.pointSettings?.enabled === true, label: value.pointSettings?.label ?? '보말', students: rows, total_balance: rows.reduce((sum, row) => sum + row.balance, 0), goals};
}

const advice = {up: '한 단계 위 책', stay: '같은 수준 더 읽기', down: '한 단계 쉬운 책'} as const;
const mistake = {missed: '빠뜨리기', changed: '바꿔 읽기', inserted: '덧붙이기'} as const;
async function speechProgress(ctx: BearerContext, classId: unknown) {
  const value = await ownedClass(ctx.uid, classId), students = await roster(value.id);
  // Numbers only: the transcript is the child's own speech and stays in ourclass.
  const snap = await db().collection('speechRecords').where('classId', '==', value.id).select('ownerUid', 'studentId', 'mode', 'accuracy', 'level', 'counts', 'source', 'metrics', 'createdAt').limit(2000).get();
  const records = snap.docs.map(doc => doc.data()).filter(row => row.ownerUid === ctx.uid);
  const readings = records.filter(row => row.mode === 'reading' && typeof row.accuracy === 'number');
  const checked = records.filter(row => row.source === 'ai' && typeof row.metrics?.corrections === 'number');
  const people = students.map(student => {
    const own = records.filter(row => row.studentId === student.id);
    if (!own.length) return null;
    const p = readingProfile(own.filter(row => row.mode === 'reading').map(row => ({accuracy: row.accuracy ?? undefined, level: row.level ?? undefined, createdAt: String(row.createdAt), counts: row.counts ?? undefined})));
    return {student: alias(student.number), practices: own.length, recent_accuracy: p.recentAccuracy, trend: p.trend, next: p.advice ? advice[p.advice] : null, next_level: p.nextLevel, common_mistake: p.commonError ? mistake[p.commonError] : null, needs_help: p.needsHelp, last_at: own.map(row => String(row.createdAt)).sort().at(-1)};
  }).filter(Boolean) as Data[];
  return {
    class: value.name, link: '/teacher/tools', practices: records.length, readings: readings.length,
    average_accuracy: readings.length ? Math.round(readings.reduce((sum, row) => sum + row.accuracy, 0) / readings.length * 10) / 10 : null,
    ai_misheard_percent: checked.length ? Math.round(checked.reduce((sum, row) => sum + row.metrics.corrections, 0) / checked.length) : null,
    needs_help: people.filter(row => row.needs_help).map(row => row.student), students: people.slice(0, LIST * 2),
  };
}

const CARD_PROGRESS_SETS = 8;
const cardLink = (value: Data, id: string) => value.setId ? `/teacher/cards/${value.setId}/report?classId=${value.classId}&distributionId=${id}` : `/teacher/cards?classId=${value.classId}`;
// A set title is the teacher's words but may hold a child's name, so it is masked with that class's roster.
const cardRow = (id: string, value: Data, className: unknown, students: Student[]) => ({
  id, class: className, title: maskNames(String(value.title ?? ''), students), due_at: value.dueAt ?? null, after_due: cardAfterDue(value), active: value.active !== false, students: value.allStudents ? new Set([...(value.targetStudentIds ?? []), ...students.map(student => student.id)]).size : value.targetCount ?? null, all_students: !!value.allStudents,
  required: value.requiredModes ? {memorize: value.requiredModes.memorize?.requiredCount ?? 0, recall: value.requiredModes.recall?.requiredCount ?? 0, spell: value.requiredModes.spell?.requiredCount ?? 0} : null,
  goal_score: value.test?.goalScore ?? null, minutes: value.requiredModes && value.test ? cardEstimateMinutes(value as Parameters<typeof cardEstimateMinutes>[0]) : null, link: cardLink(value, id),
  ...(value.type === 'drill' ? {drill: true} : {}), ...(value.planDate ? {plan_date: value.planDate} : {}), ...(value.carriedFrom?.className ? {carried_from: String(value.carriedFrom.className)} : {}),
});

/** Who finished and which words tripped the class. Only current, active target students count; names never leave this function. */
async function cardProgressOf(id: string, value: Data) {
  const [students, states] = await Promise.all([roster(value.classId), db().collection('cardProgress').where('distributionId', '==', id).select('classId', 'studentId', 'counts', 'coverage', 'cardStates', 'attempts', 'bestScore', 'mistakes', 'lateAt', 'pointRewards').get()]);
  const targets = new Set<string>(value.targetStudentIds ?? []), records = new Map(states.docs.filter(doc => doc.data().classId === value.classId).map(doc => [doc.data().studentId as string, doc.data()]));
  const learners = students.filter(student => value.allStudents || targets.has(student.id)).map(student => {
    const record = records.get(student.id), progress = publicProgress(record, value.snapshot, value.requiredModes, value.test, {dueAt: value.dueAt ?? null, afterDue: cardAfterDue(value)});
    return {number: student.number, unfinished: cardSetUnfinished(value.requiredModes, progress), goalReached: progress.goalReached, bestScore: progress.bestScore, late: !!progress.lateAt, mistakes: record?.mistakes, mastery: progress.mastery, reviewDue: progress.reviewDue};
  });
  const summary = classCardProgress(learners, value.snapshot.cards, alias);
  // 카드놀이 보말을 받은 학생 수(배부마다 필수 학습·목표 달성 한 번씩). 이름·금액 합계는 내보내지 않는다.
  const paid = (kind: string) => [...records.values()].filter(record => record.pointRewards?.[kind]).length;
  return {...summary, most_missed: summary.most_missed.map(row => ({...row, word: maskNames(String(row.word), students), meaning: maskNames(String(row.meaning), students)})), bomal_given: {study: paid('study'), goal: paid('goal')}};
}

/** How many students have a 복습 게임 record on this set, per game. Counts only: no names, scores or rankings leave here. */
async function cardGamePlayers(id: string, classId: string) {
  const rows = (await db().collection('cardGameScores').where('distributionId', '==', id).select('classId', 'games').get()).docs.filter(doc => doc.data().classId === classId);
  return Object.fromEntries(['pair', 'rain', 'puzzle'].map(game => [game, rows.filter(doc => doc.data().games?.[game]).length]));
}

/** 스피킹이 켜졌는지와 녹음을 남긴 학생 수만 알린다. 녹음 파일과 학생 이름은 베리에 주지 않는다. */
async function cardSpeakingSummary(id: string, value: Record<string, any>) {
  if (value.speaking === false || value.type === 'drill') return {on: false, students: 0};
  const rows = (await db().collection('cardSpeaking').where('distributionId', '==', id).select('classId', 'takes').get()).docs;
  return {on: true, students: rows.filter(doc => doc.data().classId === value.classId && Object.keys(doc.data().takes ?? {}).length > 0).length};
}

async function cardSets(ctx: BearerContext, classId?: unknown, distributionId?: unknown) {
  if (distributionId !== undefined) {
    const id = safeId(distributionId, '배부'), snap = await db().doc(`cardClassSets/${id}`).get();
    if (!snap.exists || snap.data()?.ownerUid !== ctx.uid) throw new BerryError('그 카드 배부를 찾지 못했어요.', 404, 'not_found');
    const value = snap.data()!, room = await ownedClass(ctx.uid, value.classId);
    return {card_sets: [{...cardRow(id, value, room.name, await roster(value.classId)), progress: await cardProgressOf(id, value), game_players: await cardGamePlayers(id, value.classId), speaking: await cardSpeakingSummary(id, value), parent_links: await cardShareCounts(id, ctx.uid)}]};
  }
  const classes = classId === undefined ? await ownedClasses(ctx.uid) : [await ownedClass(ctx.uid, classId)];
  // The list stays light (no card text); only the few sets a teacher is likely asking about load their cards and progress.
  const lists = await Promise.all(classes.map(value => db().collection('cardClassSets').where('classId', '==', value.id).select('ownerUid', 'classId', 'setId', 'title', 'dueAt', 'afterDue', 'allStudents', 'active', 'targetCount', 'targetStudentIds', 'requiredModes', 'test', 'createdAt', 'carriedFrom', 'planDate', 'type').limit(200).get()));
  const [rosters, plans] = await Promise.all([Promise.all(classes.map(value => roster(value.id))), Promise.all(classes.map(value => classSettingsRef(value.id).get()))]);
  // Each class in the teacher's order (차시 메모·과제 순서): order is the row's place in that class's list, memos are name-masked.
  const placed = lists.map((snap, index) => orderWithPlan(snap.docs.filter(doc => doc.data().ownerUid === ctx.uid).map(doc => ({id: doc.id, createdAt: String(doc.data().createdAt ?? ''), value: doc.data()})), readClassSettings(plans[index], ctx.uid).plan).map((row, position) => ({...row, position, classIndex: index})));
  const rows = placed.flat().flatMap(row => row.kind === 'set' ? [{...row, value: row.distribution.value, className: classes[row.classIndex].name, students: rosters[row.classIndex]}] : [])
    .sort((a, b) => String(b.value.createdAt ?? '').localeCompare(String(a.value.createdAt ?? ''))).slice(0, LIST * 2);
  const detailed = new Set(rows.filter(row => row.value.active !== false).slice(0, CARD_PROGRESS_SETS).map(row => row.id));
  const memos = placed.flat().flatMap(row => row.kind === 'memo' ? [{class: classes[row.classIndex].name, order: row.position + 1, text: maskNames(row.text, rosters[row.classIndex]), ...(row.hidden ? {hidden_from_students: true} : {})}] : []).slice(0, LIST);
  const card_sets = await Promise.all(rows.sort((a, b) => a.classIndex - b.classIndex || a.position - b.position).map(async row => {
    const base = {...cardRow(row.id, row.value, row.className, row.students), order: row.position + 1, ...(row.hidden ? {hidden_from_students: true} : {}), ...(row.highlight ? {highlight: true} : {})};
    if (!detailed.has(row.id)) return {...base, progress: null};
    const full = await db().doc(`cardClassSets/${row.id}`).get();
    return {...base, progress: await cardProgressOf(row.id, full.data()!), game_players: await cardGamePlayers(row.id, row.value.classId), speaking: await cardSpeakingSummary(row.id, full.data()!), parent_links: await cardShareCounts(row.id, ctx.uid)};
  }));
  // 동료 공유는 수로만: 공유한 폴더·동료 수·공유한 세트·복사해 온 세트. 동료 이메일·이름과 동료 세트 내용은 내보내지 않는다.
  // 쪽지는 반마다 켜짐 여부와 안 읽은 학생 쪽지 수만. 쪽지 글과 보낸 학생은 내보내지 않는다(교사·학생 사이 사적인 대화라서).
  const notes = (await cardNoteCounts(classes.map(value => value.id), ctx.uid)).map((row, index) => ({class: classes[index].name, enabled: row.enabled, unread: row.unread, students_waiting: row.students_waiting}));
  return {card_sets, ...(memos.length ? {memos} : {}), sharing: await cardSharingCounts(ctx.uid), notes};
}

async function classTools(ctx: BearerContext, classId?: unknown) {
  const classes = classId === undefined ? await ownedClasses(ctx.uid) : [await ownedClass(ctx.uid, classId)];
  const ids = new Set(classes.map(value => value.id)), names = new Map(classes.map(value => [value.id, value.name]));
  const [canvases, polls] = await Promise.all([
    db().collection('classCanvases').where('ownerUid', '==', ctx.uid).select('classId', 'title', 'status', 'studentIds', 'updatedAt').limit(100).get(),
    Promise.all(classes.map(value => db().collection('classPolls').where('classId', '==', value.id).select('classId', 'title', 'question', 'status', 'closesAt', 'totalVotes', 'createdAt').limit(LIST).get())),
  ]);
  return {
    canvases: canvases.docs.filter(doc => ids.has(doc.data().classId)).map(doc => ({id: doc.id, class: names.get(doc.data().classId), title: doc.data().title ?? '', status: doc.data().status, students: Array.isArray(doc.data().studentIds) ? doc.data().studentIds.length : null, updated_at: doc.data().updatedAt})).slice(0, LIST),
    polls: polls.flatMap(snap => snap.docs.map(doc => ({id: doc.id, class: names.get(doc.data().classId), title: doc.data().title ?? doc.data().question ?? '', status: doc.data().status, closes_at: doc.data().closesAt ?? null, votes: doc.data().totalVotes ?? 0}))).slice(0, LIST),
  };
}

async function moderationQueue(ctx: BearerContext, classId?: unknown) {
  const filterClass = classId === undefined ? undefined : (await ownedClass(ctx.uid, classId)).id;
  const [exhibitions, boards] = await Promise.all([exhibitionsOf(ctx.uid, filterClass), boardsOf(ctx.uid, filterClass)]);
  const rosters = new Map<string, Student[]>();
  const studentsOf = async (id: string) => {if (!rosters.has(id)) rosters.set(id, await roster(id)); return rosters.get(id)!;};
  const artworks = await Promise.all(exhibitions.filter(row => row.pending_artworks).map(async room => {
    const doc = await db().doc(`exhibitions/${room.id}`).get(), students = await studentsOf(doc.data()!.classId);
    const items = await db().collection(`exhibitions/${room.id}/artworks`).where('status', '==', 'pending').limit(LIST).get();
    return items.docs.map(item => ({exhibition: room.title, exhibition_id: room.id, link: room.link, artwork_id: item.id, title: maskNames(String(item.data().title ?? ''), students), student: label(students, item.data().studentId), uploaded_at: item.data().createdAt}));
  }));
  const posts = await Promise.all(boards.filter(row => row.pending_posts).map(async board => {
    const doc = await db().doc(`participationBoards/${board.id}`).get(), students = await studentsOf(doc.data()!.classId);
    const items = await db().collection(`participationBoards/${board.id}/posts`).where('status', '==', 'pending').limit(LIST).get();
    return items.docs.filter(item => !item.data().deleted).map(item => ({board: board.title, board_id: board.id, link: board.link, post_id: item.id, title: maskNames(String(item.data().title ?? ''), students), preview: maskNames(String(item.data().body ?? '').slice(0, 120), students), student: item.data().authorStudentId ? label(students, item.data().authorStudentId) : '선생님', posted_at: item.data().createdAt}));
  }));
  return {artworks: artworks.flat(), posts: posts.flat(), note: '사진·영상 원본은 모두의 교실 화면에서 확인해 주세요.'};
}

/** The teacher's word on each work, from one room or the class's newest rooms. Only text leaves, with classmates' names masked. */
const FEEDBACK_ROOMS = 40, FEEDBACK_WORKS = 100;
async function artworkFeedbackView(ctx: BearerContext, args: Data) {
  const number = args.student_number === undefined ? null : Number(args.student_number), feedback = ARTWORK_FEEDBACK_FILTERS.find(value => value === args.feedback) ?? 'with';
  if (number !== null && (!Number.isInteger(number) || number < 1)) throw new BerryError('학생 번호를 확인해 주세요.');
  let classId: string, rooms: Data[], total = 1;
  if (args.exhibition_id !== undefined) {
    const doc = await db().doc(`exhibitions/${safeId(args.exhibition_id, '전시실')}`).get();
    if (!doc.exists || doc.data()!.ownerUid !== ctx.uid) throw new BerryError('이 전시실을 찾을 수 없어요.', 404, 'not_found');
    classId = String(doc.data()!.classId); rooms = [{id: doc.id, ...doc.data()}];
    if (args.class_id !== undefined && args.class_id !== classId) throw new BerryError('이 전시실은 그 학급의 전시실이 아니에요.');
  } else if (args.class_id !== undefined) {
    classId = (await ownedClass(ctx.uid, args.class_id)).id;
    const all = (await exhibitionsOf(ctx.uid, classId)).sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')));
    total = all.length; rooms = all.slice(0, FEEDBACK_ROOMS);
  } else throw new BerryError('exhibition_id나 class_id 중 하나를 알려 주세요.');
  const students = await roster(classId), masked = (text: string) => maskNames(text, students);
  if (number !== null && !students.some(student => student.number === number)) throw new BerryError(`${number}번 학생을 찾을 수 없어요.`, 404, 'not_found');
  const found = await Promise.all(rooms.map(async room => {
    const snap = await db().collection(`exhibitions/${room.id}/artworks`).select('studentId', 'title', 'status', 'artworkDate', 'reviewedAt', 'feedback').get();
    return {room, ...artworkFeedback(students, snap.docs.map(doc => ({id: doc.id, ...doc.data()})), {feedback, number})};
  }));
  const rows = found.flatMap(({room, rows: works}) => works.map(work => ({
    exhibition: masked(String(room.title ?? '')), exhibition_id: room.id, link: `/teacher/exhibitions?exhibition=${room.id}`, artwork_id: work.artworkId, title: masked(work.title), student: label(students, work.studentId),
    status: work.status, artwork_date: work.artworkDate, reviewed_at: seoulTime(work.reviewedAt), feedback: work.feedback === null ? null : masked(work.feedback),
  })));
  return {
    counts: {artworks: found.reduce((sum, row) => sum + row.artworks, 0), with_feedback: found.reduce((sum, row) => sum + row.withFeedback, 0), matched: rows.length},
    rooms_read: rooms.length, rooms_total: total, artworks: rows.slice(0, FEEDBACK_WORKS),
    ...(rows.length > FEEDBACK_WORKS || total > rooms.length ? {note: '양이 많아 일부만 보여 줘요. 전시실이나 학생을 하나 골라 다시 읽어 주세요.'} : {}),
  };
}

/** Packs live under the teacher's own path; free text is masked with the linked class's roster. */
async function neighborhoodPacks(ctx: BearerContext, args: Data) {
  const classId = args.class_id === undefined ? '' : (await ownedClass(ctx.uid, args.class_id)).id;
  const snap = await db().collection(`users/${ctx.uid}/neighborhoodPacks`).orderBy('createdAt', 'desc').select('title', 'region', 'grade', 'unit', 'classId', 'createdAt', 'sketch').limit(200).get();
  const found = filterPacks(snap.docs.map(doc => ({id: doc.id, data: doc.data()})), {q: String(args.query ?? '').slice(0, 100), classId, from: String(args.from ?? ''), to: String(args.to ?? '')});
  const shown = found.slice(0, LIST), names = new Map((await ownedClasses(ctx.uid)).map(value => [value.id, String(value.name)]));
  const rosters = new Map(await Promise.all([...new Set(shown.map(doc => String(doc.data.classId ?? '')).filter(id => names.has(id)))].map(async id => [id, await roster(id)] as const)));
  return {count: found.length, link: PACK_LINK, packs: shown.map(doc => packSummary(doc, names.get(doc.data.classId) ?? null, text => maskNames(text, rosters.get(doc.data.classId) ?? [])))};
}
async function neighborhoodPack(ctx: BearerContext, packId: unknown) {
  const doc = await db().doc(`users/${ctx.uid}/neighborhoodPacks/${safeId(packId, '동네 탐험 자료')}`).get();
  if (!doc.exists) throw new BerryError('이 동네 탐험 자료를 찾을 수 없어요.', 404, 'not_found');
  const data = doc.data()!, linked = data.classId ? await ownedClass(ctx.uid, data.classId).catch(() => null) : null, students = linked ? await roster(linked.id) : [];
  return packDetail({id: doc.id, data}, linked ? String(linked.name) : null, text => maskNames(text, students));
}

async function storageView(ctx: BearerContext) {
  const plan = await teacherStorage(ctx.uid, 30_000);
  return {
    quota: formatStorage(plan.quotaBytes), used: formatStorage(plan.usedBytes), reserved: formatStorage(plan.reservedBytes), remaining: formatStorage(plan.remainingBytes),
    percent: Math.round(plan.usedBytes / Math.max(1, plan.quotaBytes) * 100), level: plan.level, period_end: plan.periodEnd, days_left: plan.daysLeft,
    categories: Object.fromEntries(Object.entries(plan.categories ?? {}).map(([key, bytes]) => [key, formatStorage(Number(bytes) || 0)])),
  };
}

export async function callClassroomTool(name: string, args: Data, ctx: BearerContext) {
  switch (name) {
    case 'get_signals': return signals(ctx);
    case 'get_storage': return storageView(ctx);
    case 'list_exhibitions': return {exhibitions: (await exhibitionsOf(ctx.uid, args.class_id === undefined ? undefined : (await ownedClass(ctx.uid, args.class_id)).id)).slice(0, LIST * 2)};
    case 'search_exhibitions': return searchExhibitions(ctx, args);
    case 'get_artwork_feedback': return artworkFeedbackView(ctx, args);
    case 'list_boards': return {boards: (await boardsOf(ctx.uid, args.class_id === undefined ? undefined : (await ownedClass(ctx.uid, args.class_id)).id)).slice(0, LIST * 2)};
    case 'get_moderation_queue': return moderationQueue(ctx, args.class_id);
    case 'get_quiz_status': return quizStatus(ctx, args.class_id);
    case 'get_reading_status': return readingStatus(ctx, args.class_id);
    case 'get_review_status': return reviewStatus(ctx, args.class_id);
    case 'get_playground_status': return playgroundStatus(ctx, args.class_id);
    case 'get_points': return points(ctx, args.class_id);
    case 'list_card_sets': return cardSets(ctx, args.class_id, args.distribution_id);
    case 'find_base_vocab': return (await import('@/lib/server/cards-base-vocab')).findBaseVocab(args);
    case 'get_speech': return speechProgress(ctx, args.class_id);
    case 'list_class_tools': return classTools(ctx, args.class_id);
    case 'get_dictionary_info': return dictionaryInfo({configured: !!process.env.STDICT_API_KEY?.trim(), disabled: !menuFlags().dictionary});
    case 'list_neighborhood_packs': return neighborhoodPacks(ctx, args);
    case 'get_neighborhood_pack': return neighborhoodPack(ctx, args.pack_id);
  }
  throw new BerryError(`알 수 없는 도구예요: ${name}`, 404, 'not_found');
}
