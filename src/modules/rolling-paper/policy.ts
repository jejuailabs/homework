/**
 * 롤링페이퍼 규칙(서버·화면·베리가 함께 쓴다). 저장 위치:
 * `rollingPapers/{id}`(한 학급의 롤링페이퍼 한 판), `rollingPaperNotes/{판}_{쓴 사람}_{받는 학생}`(쪽지 한 장).
 * 한 사람이 한 친구에게 쪽지 한 장만 쓴다(다시 쓰면 고쳐진다). 선생님 쪽지는 쓴 사람이 `teacher`.
 * 공개 전에는 받는 학생도 자기 쪽지를 못 본다. 선생님이 읽어 보고 숨길 쪽지를 숨긴 뒤 공개한다.
 */
export class PaperError extends Error {}

export const MAX_TEXT = 200, MAX_TITLE = 40, FONT_COUNT = 6, TEACHER = 'teacher';
export const STATUSES = ['writing', 'revealed'] as const;
export type PaperStatus = typeof STATUSES[number];

export type TemplateId = 'tree' | 'sea' | 'canola' | 'night' | 'chalk' | 'olle' | 'party' | 'camellia' | 'stone';
export type Template = {id: TemplateId; name: string; about: string; send: string; occasion: string; layout: 'scatter' | 'masonry' | 'path' | 'grid'; jerry: string; jurry: string};
/** 제리·주리 옷(berry-set 모티프)은 my-space 베리 옷장과 같은 그림을 쓴다. */
export const TEMPLATES: Template[] = [
  {id: 'tree', name: '제주 감귤나무', about: '귤나무에 친구 마음이 귤로 열려요', send: '귤 편지', occasion: '학년말 · 생일', layout: 'scatter', jerry: 'hallabong', jurry: 'hallabong'},
  {id: 'sea', name: '해녀 바다', about: '바다 밑에서 물방울 편지가 올라와요', send: '물방울 편지', occasion: '응원 · 여름', layout: 'scatter', jerry: 'haenyeo', jurry: 'haenyeo'},
  {id: 'canola', name: '유채꽃 졸업 앨범', about: '친구 캐릭터 폴라로이드에 한마디', send: '사진 편지', occasion: '졸업 · 봄', layout: 'masonry', jerry: 'canola', jurry: 'canola'},
  {id: 'night', name: '밤하늘 별자리', about: '쪽지를 이으면 내 별자리가 돼요', send: '별 편지', occasion: '생일 · 응원', layout: 'scatter', jerry: 'scarf', jurry: 'kite'},
  {id: 'chalk', name: '교실 칠판', about: '분필로 한 줄씩 남긴 우리 반 칠판', send: '분필 편지', occasion: '학년말 · 종업식', layout: 'masonry', jerry: 'overalls', jurry: 'overalls'},
  {id: 'olle', name: '올레길 엽서 지도', about: '올레길 따라 이어지는 엽서', send: '엽서', occasion: '전학 · 이별', layout: 'path', jerry: 'olle', jurry: 'olle'},
  {id: 'party', name: '생일 파티', about: '가랜드 아래 알록달록 축하 카드', send: '축하 카드', occasion: '생일', layout: 'masonry', jerry: 'bowtie', jurry: 'beret'},
  {id: 'camellia', name: '동백꽃 편지', about: '동백 봉인을 붙인 편지 봉투', send: '동백 편지', occasion: '학년말 · 겨울', layout: 'masonry', jerry: 'camellia', jurry: 'camellia'},
  {id: 'stone', name: '돌하르방 칭찬 도장판', about: '현무암 판에 칭찬 도장을 꾹', send: '칭찬 도장', occasion: '칭찬 · 감사', layout: 'grid', jerry: 'hareubang', jurry: 'hareubang'},
];
export const templateOf = (value: unknown) => TEMPLATES.find(template => template.id === value) ?? TEMPLATES[0];
export const STAMPS = ['최고', '친절', '고마워', '멋져', '짱', '응원', '따뜻', '용감'];

export type PaperDoc = {
  ownerUid: string; classId: string; title: string; template: TemplateId; anonymous: boolean; status: PaperStatus;
  createdAt: string; updatedAt: string; revealedAt: string | null; deletedAt: string | null; version: number;
};
export type NoteDoc = {
  paperId: string; classId: string; fromId: string; toId: string; text: string; font: number; anonymous: boolean; hidden: boolean;
  createdAt: string; updatedAt: string;
};
export type Pupil = {id: string; number: number; name: string; character: string};

const ID = /^[A-Za-z0-9_-]{1,128}$/;
export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
export const noteKey = (paperId: string, fromId: string, toId: string) => `${paperId}_${fromId}_${toId}`;

/** 글: 보이지 않는 제어 문자를 빼고, 빈 줄은 하나까지만 남긴다. */
export function cleanText(value: unknown, max: number, label: string) {
  if (typeof value !== 'string') throw new PaperError(`${label}을 적어 주세요.`);
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new PaperError(`${label}을 적어 주세요.`);
  if ([...text].length > max) throw new PaperError(`${label}은 ${max}자까지 쓸 수 있어요.`);
  return text;
}

/** 새로 만들 때는 빠진 값을 기본값으로, 고칠 때는 보낸 값만 확인한다. */
export function paperSettings(input: Record<string, unknown>, creating: boolean) {
  const out: Partial<Pick<PaperDoc, 'title' | 'template' | 'anonymous'>> = {};
  if (creating || Object.hasOwn(input, 'title')) out.title = cleanText(input.title ?? '우리 반 롤링페이퍼', MAX_TITLE, '제목').replace(/\n/g, ' ');
  if (creating || Object.hasOwn(input, 'template')) {
    const template = input.template ?? 'tree';
    if (!TEMPLATES.some(item => item.id === template)) throw new PaperError('꾸미기 모양을 다시 골라 주세요.');
    out.template = template as TemplateId;
  }
  if (creating || Object.hasOwn(input, 'anonymous')) {
    if (input.anonymous !== undefined && typeof input.anonymous !== 'boolean') throw new PaperError('익명 쓰기 설정을 확인해 주세요.');
    out.anonymous = input.anonymous !== false;
  }
  return out;
}
export function statusInput(value: unknown): PaperStatus {
  if (!STATUSES.includes(value as PaperStatus)) throw new PaperError('상태를 확인해 주세요.');
  return value as PaperStatus;
}
/** 쪽지 한 장. 익명은 선생님이 허락한 판에서만, 선생님 쪽지는 익명이 아니다. */
export function noteInput(input: Record<string, unknown>, anonymousAllowed: boolean) {
  const text = cleanText(input.text, MAX_TEXT, '쪽지');
  const font = input.font === undefined ? 0 : input.font;
  if (!Number.isInteger(font) || (font as number) < 0 || (font as number) >= FONT_COUNT) throw new PaperError('글씨체를 다시 골라 주세요.');
  if (input.anonymous !== undefined && typeof input.anonymous !== 'boolean') throw new PaperError('익명 설정을 확인해 주세요.');
  if (input.anonymous === true && !anonymousAllowed) throw new PaperError('이 롤링페이퍼는 이름을 밝히고 써요.');
  return {text, font: font as number, anonymous: input.anonymous === true};
}

/** 학생마다 쓴 쪽지·받은 쪽지 수. 숨긴 쪽지도 "쓴 것"에는 넣고 "받은 것"에서는 뺀다. 지금 명단에 없는 학생의 쪽지는 세지 않는다. */
export function progress(roster: Pupil[], notes: Pick<NoteDoc, 'fromId' | 'toId' | 'hidden'>[]) {
  const known = new Set(roster.map(pupil => pupil.id)), rows = new Map(roster.map(pupil => [pupil.id, {wrote: 0, received: 0, teacher: false}]));
  for (const note of notes) {
    if (!known.has(note.toId)) continue;
    if (note.fromId === TEACHER) {rows.get(note.toId)!.teacher = true; continue;}
    if (!known.has(note.fromId) || note.fromId === note.toId) continue;
    rows.get(note.fromId)!.wrote += 1;
    if (!note.hidden) rows.get(note.toId)!.received += 1;
  }
  const friends = Math.max(0, roster.length - 1), list = roster.map(pupil => ({id: pupil.id, ...rows.get(pupil.id)!}));
  return {
    friends, students: list,
    notes: list.reduce((sum, row) => sum + row.wrote, 0),
    /** 아무에게서도 쪽지를 못 받은 학생: 공개 전에 선생님이 챙겨야 한다. */
    empty: list.filter(row => row.received === 0).map(row => row.id),
    done: list.filter(row => friends > 0 && row.wrote >= friends).length,
  };
}

/** 공개된 판에서 받는 학생이 보는 쪽지. 숨긴 쪽지는 빼고, 익명이면 쓴 사람을 지운다. 선생님 쪽지는 따로. */
export function receivedView(notes: NoteDoc[], toId: string, roster: Pupil[]) {
  const people = new Map(roster.map(pupil => [pupil.id, pupil]));
  const mine = notes.filter(note => note.toId === toId && !note.hidden && note.fromId !== toId);
  const teacher = mine.find(note => note.fromId === TEACHER);
  const friends = mine.filter(note => note.fromId !== TEACHER && people.has(note.fromId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.fromId.localeCompare(b.fromId))
    .map((note, index) => {
      // 번호는 순서뿐: 익명 쪽지에서 쓴 사람을 거꾸로 알아낼 수 없게 한다.
      const author = people.get(note.fromId)!;
      return {id: String(index + 1), text: note.text, font: note.font, anonymous: note.anonymous, from: note.anonymous ? null : {name: author.name, character: author.character}};
    });
  return {teacher: teacher ? {text: teacher.text, font: teacher.font} : null, notes: friends};
}

// ---- 누구에게 열려 있나 (알림장과 같은 방식) ----
export type PaperAccess = {mode: 'admins' | 'allowlist' | 'all' | 'off'; teacherUids: string[]};
/** 문서가 없으면 관리자만. 모르는 값도 관리자만으로 본다. */
export function paperAccess(value: unknown): PaperAccess {
  const data = (value ?? {}) as Partial<PaperAccess>;
  const mode = data.mode === 'all' || data.mode === 'allowlist' || data.mode === 'off' ? data.mode : 'admins';
  return {mode, teacherUids: Array.isArray(data.teacherUids) ? data.teacherUids.filter(isId).slice(0, 500) : []};
}
export function paperAllowed(config: PaperAccess, uid: string, role: string, killSwitch?: string) {
  if (killSwitch === 'true' || role === 'student' || config.mode === 'off') return false;
  if (role === 'admin' || role === 'superadmin') return true;
  return config.mode === 'all' || config.mode === 'allowlist' && config.teacherUids.includes(uid);
}
