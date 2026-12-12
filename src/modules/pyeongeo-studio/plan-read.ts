/**
 * 긴 수행평가 계획을 조각내 읽고 합친다. 모델 호출(ask)은 밖에서 받는다 — 시험에서는 가짜 ask로 돌린다.
 */
import type {Ask} from './generate';
import {PLAN_CONCURRENCY, PLAN_INSTRUCTIONS, PLAN_MAX_TOKENS, PLAN_SCHEMA, chunkMaterial, mergePlanItems, parsePlan, planChunks} from './plan';
import type {PlanItem} from './types';

/** 읽은 조각 목록: 어디부터 어디까지(글자 위치) 보냈고 평가 몇 건이 나왔는지. 실패한 조각은 items가 null. */
export type PlanPart = {from: number; to: number; items: number | null};

/**
 * 계획 문서를 조각내 3개씩 함께 읽고, 실패한 조각만 한 번 더 읽은 뒤 합친다. 짧은 문서는 예전처럼 한 번만 부른다.
 * 조각을 하나도 못 읽으면 첫 실패 이유를 그대로 알린다(예: 사용 한도).
 */
export async function readPlan(material: string, ask: Ask, nonce: string) {
  const chunks = planChunks(material), found: (PlanItem[] | null)[] = chunks.map(() => null);
  const one = async (index: number, round: number) => {
    const text = await ask(PLAN_INSTRUCTIONS, chunkMaterial(chunks, index), {
      maxTokens: PLAN_MAX_TOKENS, format: {name: 'assessment_plan', schema: PLAN_SCHEMA}, nonce: chunks.length === 1 && round === 0 ? nonce : `${nonce}:${index}:${round}`,
    });
    // 답이 잘려 JSON이 깨졌으면 실패로 보고 그 조각만 다시 읽는다.
    try {JSON.parse(text);} catch {throw new Error('PLAN_TRUNCATED');}
    return parsePlan(text);
  };
  let firstError: unknown;
  for (const round of [0, 1]) {
    const todo = chunks.map((_, index) => index).filter(index => !found[index]);
    for (let start = 0; start < todo.length; start += PLAN_CONCURRENCY) {
      const batch = todo.slice(start, start + PLAN_CONCURRENCY), settled = await Promise.allSettled(batch.map(index => one(index, round)));
      settled.forEach((outcome, at) => {if (outcome.status === 'fulfilled') found[batch[at]] = outcome.value; else firstError ??= outcome.reason;});
    }
    if (found.every(Boolean)) break;
  }
  if (!found.some(Boolean)) throw firstError ?? new Error('NO_PLAN');
  const parts: PlanPart[] = chunks.map((chunk, index) => ({from: chunk.from, to: chunk.to, items: found[index]?.length ?? null}));
  return {items: mergePlanItems(found.map(list => list ?? [])), parts, total: material.length};
}
