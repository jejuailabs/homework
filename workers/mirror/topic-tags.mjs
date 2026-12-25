/**
 * Topic hashtags from a room's or a homework's own words. A copy of src/lib/exhibition-tags.ts, because this worker is
 * deployed alone; src/modules/work-map/run-tests.mjs fails when the two disagree.
 */
const EXHIBITION_TAG_LIMIT = 10, EXHIBITION_TAG_LENGTH = 20;
// Long particles always come off; one-letter ones only from 3+ letter words, so 가을·사과·고양이 stay whole.
const LONG_PARTICLES = /(으로부터|에게서|한테서|에서는|에서도|으로는|으로|에서|에게|한테|까지|부터|처럼|이랑|하고|보다)$/;
const SHORT_PARTICLES = /[은는을를의에와과로]$/;
const stem = word => {
  const long = word.replace(LONG_PARTICLES, '');
  if (long !== word) return long;
  return word.length >= 3 ? word.replace(SHORT_PARTICLES, '') : word;
};
const STOPWORDS = new Set(['전시', '전시실', '전시회', '작품', '작품들', '우리', '우리반', '우리들', '우리들의', '학년', '숙제', '모음', '모아', '모아보기', '함께', '그리고', '이번', '오늘', '나의', '친구', '친구들', 'the', 'and', 'our', 'class', 'exhibition', 'artwork', 'artworks']);
// Sentence endings (그려요, 만들었다) are not topics.
const VERB_ENDINGS = /(어요|아요|해요|려요|니다|세요|었다|았다|했다|하기)$/;
const SUBJECTS = [
  ['미술', /그림|그리기|그려|색칠|미술|수채화|판화|포스터|만들기|조형|점토|콜라주|드로잉|스케치/],
  ['과학', /과학|실험|관찰|식물|곤충|동물|날씨|별자리|우주|화산|자석/],
  ['국어', /국어|일기|동시|시화|독서|독후|글쓰기|낱말|받아쓰기|편지/],
  ['사회', /사회|지도|마을|고장|역사|문화재|직업|지역/],
  ['수학', /수학|도형|무늬|규칙|그래프|측정|분수/],
  ['음악', /음악|악기|노래|리코더|가락/],
  ['체육', /체육|운동|달리기|놀이|줄넘기/],
];

/** One hashtag word: no '#', no spaces or symbols, at most 20 characters. Empty when nothing usable is left. */
export function normalizeTag(raw) {
  return String(raw ?? '').normalize('NFC').replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, EXHIBITION_TAG_LENGTH).toLowerCase();
}
export function normalizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(normalizeTag).filter(Boolean))].slice(0, EXHIBITION_TAG_LIMIT);
}

const seoulDate = iso => {const time = Date.parse(iso); return Number.isFinite(time) ? new Date(time + 9 * 3_600_000) : null;};
const season = month => month >= 3 && month <= 5 ? '봄' : month >= 6 && month <= 8 ? '여름' : month >= 9 && month <= 11 ? '가을' : '겨울';

const topicWords = text => text.split(/[^\p{L}\p{N}]+/u).map(stem)
  .filter(word => word.length >= 2 && !/^\d+$/.test(word) && !VERB_ENDINGS.test(word) && !STOPWORDS.has(word.toLowerCase()));

/** Topic words of the title (the description's only when the title has fewer than two), then subject, season, month, grade and source. */
export function autoTags(room) {
  // Descriptions are sentences ("낙엽을 모아 만든 작품"); their words are a fallback, not the topic.
  const titled = normalizeTags(topicWords(room.title ?? ''));
  const words = titled.length >= 2 ? titled : normalizeTags([...titled, ...topicWords((room.description ?? '').slice(0, 200))]);
  const text = `${room.title ?? ''} ${room.description ?? ''}`;
  const subject = SUBJECTS.find(([, pattern]) => pattern.test(text))?.[0];
  const date = seoulDate(room.createdAt ?? ''), month = date ? date.getUTCMonth() + 1 : 0;
  const grade = /^[1-6]$/.test(String(room.grade ?? '').trim()) ? `${String(room.grade).trim()}학년` : '';
  const topic = words.slice(0, 4);
  return normalizeTags([...topic, subject, month ? season(month) : '', month ? `${month}월` : '', grade, room.linkedAssignmentId ? '숙제' : '']);
}

/** Saved tags win; rooms made before tags existed get their automatic ones. */
export const effectiveTags = (room) =>
  Array.isArray(room.tags) ? normalizeTags(room.tags) : autoTags(room);
