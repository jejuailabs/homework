import {toolCatalog} from '@/lib/tool-catalog';

/**
 * 교실 앱 진열장의 앱 목록. 수업 화면에 잠깐 띄우는 작은 도구는 베리 보드가 맡고, 여기에는 만들고 나눠 주고 남기는 앱만 둔다.
 * `student`는 학생이 들어가는 주소다. 있으면 공유하기가 우리 반 학생용이 되고, 없으면 동료 선생님용이 된다.
 * `status`는 열린 계정에만 보여야 하는 앱의 확인 주소({available})다.
 */
export type ClassApp = {id: string; name: string; what: string; href: string; student?: string; status?: string; words: string};
export const CLASS_APPS: ClassApp[] = [
  {id: 'coloring', name: '컬러링', what: '사진이 색칠 도안이 돼요', href: '/teacher/coloring', student: '/student/coloring', status: '/api/coloring/status', words: '색칠 도안 그림 미술 색칠공부 사진 전시'},
  {id: 'rolling-paper', name: '롤링페이퍼', what: '친구에게 쪽지를 남겨요', href: '/teacher/rolling-paper', student: '/student/rolling-paper', status: '/api/rolling-paper/status', words: '쪽지 편지 칭찬 졸업 생일 마음'},
  {id: 'boards', name: '참여보드', what: '글과 사진을 함께 모아요', href: '/teacher/boards', student: '/student/boards', words: '게시판 의견 사진 글 댓글 모으기'},
  {id: 'books', name: '우리 반 문집', what: '작품을 책 한 권으로 묶어요', href: '/teacher/books', words: '책 인쇄 작품집 학급 문집 만들기'},
  {id: 'canvas', name: '함께캔버스', what: '모둠이 한 판에 같이 그려요', href: '/teacher/tools/canvas', student: '/student/canvases', words: '협업 모둠 메모 판 그리기'},
  {id: 'vote', name: '우리 반 투표', what: '손들지 않고 골라요', href: '/teacher/tools/vote', student: '/student/polls', words: '투표 설문 의견 고르기'},
  {id: 'sketchbook', name: '스케치북', what: '손으로 그리고 모아 둬요', href: '/teacher/tools/sketchbook', words: '그림 그리기 펜 붓'},
  {id: 'guess-face', name: '누구일까요?', what: '사진으로 친구를 맞혀요', href: '/teacher/tools/guess-face', words: '얼굴 퀴즈 게임 친구'},
  {id: 'matching', name: '같은 그림 찾기', what: '모둠끼리 겨뤄요', href: '/teacher/tools/matching', words: '짝 맞추기 게임 카드 도블'},
  {id: 'speech-studio', name: '말하기·읽기', what: '읽고 녹음하고 들어 봐요', href: '/teacher/tools/speech-studio', words: '녹음 읽기 발음 말하기 스튜디오 낭독'},
  {id: 'neighborhood', name: '우리 동네 탐험', what: '학교 둘레로 사회 수업을', href: '/teacher/tools/neighborhood', words: '지도 사회 고장 약도 백지도'},
  {id: 'handwriting', name: '사진 글 정리', what: '손글씨를 글로 옮겨요', href: '/teacher/tools/handwriting', words: '받아쓰기 일기 맞춤법 글씨'},
  {id: 'dictionary', name: '국어사전', what: '뜻을 세 단계로 풀어 줘요', href: '/teacher/tools/dictionary', words: '낱말 단어 뜻 어휘'},
  {id: 'screen', name: '교실 화면', what: '지금 교시와 시간표를 띄워요', href: '/teacher/screen', words: '전자칠판 시간표 교시 알림'},
];
/** 선생님 혼자 쓰는 준비·기록 도구. 그림 없이 이름으로 짧게 보여 준다. */
export const DESK_TOOLS: ClassApp[] = [
  ...toolCatalog.filter(tool => tool.category === 'prepare' && tool.id !== 'neighborhood' || tool.id === 'notes').map(tool => ({id: tool.id, name: tool.ko, what: '', href: `/teacher/tools/${tool.id}`, words: tool.en})),
  {id: 'pyeongeo', name: '평어생성기', what: '', href: '/teacher/pyeongeo-studio', status: '/api/pyeongeo-studio/status', words: '생기부 평어 세특 교과 행동특성'},
];
export const findApps = (apps: readonly ClassApp[], query: string) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? apps.filter(app => {const text = `${app.name} ${app.what} ${app.words}`.toLowerCase(); return words.every(word => text.includes(word));}) : [...apps];
};
