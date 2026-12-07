/**
 * 성취기준·특성 자료. 출처: cyeons/NeisAutoInput (MIT License) resources/achievement_standards.json, behavior_traits.json.
 * 공식 원문(교육부 고시 제2022-33호) 대조 전 시험 자료다. 탑재 전에 대조한다.
 */
import standardsJson from './data/standards.json';
import traitsJson from './data/traits.json';
import {StudioInputError, type StandardText} from './policy';
import type {StandardsData, TraitsData} from './types';

export const STANDARDS = standardsJson as StandardsData;
export const TRAITS = traitsJson as TraitsData;
export const SOURCE_NOTE = '성취기준·특성 자료: cyeons/NeisAutoInput (MIT License). 공식 원문 대조 전 시험 자료예요.';

export const bandsOf = () => STANDARDS.bands.map(band => band.band);
export const subjectsOf = (band: string) => STANDARDS.bands.find(item => item.band === band)?.subjects ?? [];

/** 화면이 보낸 코드를 자료에서 다시 찾는다. 자료에 없는 코드는 받지 않는다. */
export function standardsFor(band: string, subject: string, codes: string[]): StandardText[] {
  const found = subjectsOf(band).find(item => item.name === subject);
  if (!found) throw new StudioInputError('학년군과 과목을 다시 골라 주세요.');
  const rows = new Map(found.domains.flatMap(domain => domain.standards).map(row => [row[0], row]));
  return codes.map(code => {
    const row = rows.get(code);
    if (!row) throw new StudioInputError('성취기준을 다시 골라 주세요.');
    return {code, text: row[1], ...(row[2] ? {level: row[2]} : {})};
  });
}
/** 교과 키워드 칩: 과목 이름이 맞는 묶음, 없으면 '기타'. */
export function subjectTraits(subject: string) {
  const plain = subject.replace(/\s/g, '');
  return TRAITS.subject.find(item => item.label === plain)?.traits ?? TRAITS.subject.find(item => item.label === '기타')?.traits ?? [];
}
