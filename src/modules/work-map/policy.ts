import type {Found, FoundSummary, WorkCondition} from './types';

export class WorkMapInputError extends Error {}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const SUMMARY_TITLES = 8;
/** Compared without spaces, case or '#', so "받아 쓰기" finds "받아쓰기". The query folds the stored side the same way. */
export const fold = (value: string) => value.normalize('NFC').replace(/[\s#]+/g, '').toLowerCase();
function words(raw: unknown, label: string) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 10) throw new WorkMapInputError(`${label}을(를) 10개 이내로 알려 주세요.`);
  return [...new Set(raw.map(item => fold(String(item ?? '')).slice(0, 40)).filter(Boolean))];
}
/** Checks a condition from outside. Nothing given is an error: "everything" has to be asked for on purpose. */
export function conditionOf(raw: unknown): Required<Omit<WorkCondition, 'made' | 'kind' | 'hasText'>> & Pick<WorkCondition, 'made' | 'kind' | 'hasText'> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new WorkMapInputError('찾을 조건을 알려 주세요.');
  const v = raw as Record<string, unknown>;
  const unknown = Object.keys(v).find(key => !['words', 'any', 'made', 'kind', 'hasText', 'from', 'to', 'students'].includes(key));
  // A misspelt condition would silently widen the result.
  if (unknown) throw new WorkMapInputError(`알 수 없는 조건이에요: ${unknown.slice(0, 40)}`);
  const all = words(v.words, '찾을 말'), any = words(v.any, '찾을 말');
  if (Array.isArray(v.words) && v.words.length && !all.length || Array.isArray(v.any) && v.any.length && !any.length) throw new WorkMapInputError('찾을 말을 확인해 주세요.');
  if (v.made !== undefined && !['homework', 'exhibition', 'added'].includes(v.made as string)) throw new WorkMapInputError('어디서 온 작품인지 확인해 주세요.');
  if (v.kind !== undefined && !['photo', 'video'].includes(v.kind as string)) throw new WorkMapInputError('작품 종류를 확인해 주세요.');
  if (v.hasText !== undefined && typeof v.hasText !== 'boolean') throw new WorkMapInputError('글이 있는지 여부를 확인해 주세요.');
  for (const day of [v.from, v.to]) if (day !== undefined && (typeof day !== 'string' || !DAY.test(day))) throw new WorkMapInputError('날짜를 확인해 주세요.');
  const from = (v.from as string) ?? '', to = (v.to as string) ?? '';
  if (from && to && from > to) throw new WorkMapInputError('시작일이 종료일보다 늦어요.');
  const students = v.students ?? [];
  if (!Array.isArray(students) || students.length > 100 || students.some(n => !Number.isInteger(n) || n < 0 || n > 999)) throw new WorkMapInputError('학생 번호를 확인해 주세요.');
  const given = all.length || any.length || v.made || v.kind || v.hasText !== undefined || from || to || students.length;
  if (!given) throw new WorkMapInputError('찾을 조건을 하나 이상 알려 주세요.');
  return {words: all, any, from, to, students: [...new Set(students as number[])], ...(v.made ? {made: v.made as WorkCondition['made']} : {}), ...(v.kind ? {kind: v.kind as WorkCondition['kind']} : {}), ...(v.hasText === undefined ? {} : {hasText: v.hasText as boolean})};
}
/** Topics with the most works first. `mask` hides children's names in titles before they leave for Berry. */
export function summaryOf(found: Found, mask: (title: string) => string): FoundSummary {
  const topics = new Map<string, {title: string; count: number}>();
  for (const w of found.works) {const t = topics.get(w.topic); if (t) t.count++; else topics.set(w.topic, {title: w.topicTitle, count: 1});}
  const list = [...topics.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'ko'));
  return {works: found.works.length, topics: list.length, of: found.total, titles: list.slice(0, SUMMARY_TITLES).map(t => `${mask(t.title).slice(0, 40)} (${t.count}점)`), moreTopics: Math.max(0, list.length - SUMMARY_TITLES), complete: found.map.complete, behind: found.map.behind};
}
