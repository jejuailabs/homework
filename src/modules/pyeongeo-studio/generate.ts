/**
 * 반 전체 생성: 학생을 8명씩 묶어 3묶음씩 함께 요청하고, 답에서 빠진 번호만 한 번 더 요청한다.
 * 모델 호출(ask)은 밖에서 받는다 — 운영은 계량되는 teacherAiText, 로컬 시험 화면은 직접 호출.
 */
import {standardsFor} from './catalog';
import {RESULT_SCHEMA, batches, instructions, material, maxTokensFor, parseResult} from './policy';
import type {GenerateRequest, GenerateResponse, GenerateResult, StudentInput} from './types';

export type Ask = (instructions: string, material: string, options: {maxTokens: number; format: {name: string; schema: object}; nonce: string}) => Promise<string>;
const CONCURRENCY = 3;

export async function generate(request: GenerateRequest, ask: Ask): Promise<GenerateResponse> {
  const standards = request.kind === 'subject' ? standardsFor(request.band, request.subject, request.standards) : [];
  const rules = instructions(request.kind), nonce = request.nonce ?? '';
  const run = async (students: StudentInput[], round: number) => {
    const ids = students.map(student => student.id);
    const text = await ask(rules, material(request, standards, students), {maxTokens: maxTokensFor(students.length, request.candidates, request.targetBytes), format: {name: 'pyeongeo_drafts', schema: RESULT_SCHEMA}, nonce: `${nonce}:${round}`});
    return parseResult(text, ids, request.candidates);
  };
  const results = new Map<string, GenerateResult>();
  let missing: StudentInput[] = [], firstError: unknown;
  const groups = batches(request.students);
  for (let start = 0; start < groups.length; start += CONCURRENCY) {
    const settled = await Promise.allSettled(groups.slice(start, start + CONCURRENCY).map(group => run(group, 0)));
    settled.forEach((outcome, index) => {
      const group = groups[start + index];
      if (outcome.status === 'rejected') {
        firstError ??= outcome.reason;
        missing.push(...group);
        return;
      }
      for (const row of outcome.value.results) results.set(row.id, row);
      missing.push(...group.filter(student => outcome.value.missing.includes(student.id)));
    });
  }
  if (missing.length) {
    const retry = await Promise.allSettled(batches(missing).map(group => run(group, 1)));
    retry.forEach(outcome => {if (outcome.status === 'fulfilled') for (const row of outcome.value.results) results.set(row.id, row); else firstError ??= outcome.reason;});
    missing = missing.filter(student => !results.has(student.id));
  }
  // 하나도 못 만들면(예: 사용 한도) 첫 실패 이유를 그대로 알린다.
  if (!results.size) throw firstError ?? new Error('NO_RESULTS');
  return {results: request.students.filter(student => results.has(student.id)).map(student => results.get(student.id)!), missing: missing.map(student => student.id)};
}
