/**
 * 평어생성기 동작 세 가지(generate·plan·bank)를 한곳에 둔다. 모델 호출(ask)과 파일 읽기(files)는 밖에서 받는다 —
 * 운영은 계량되는 teacherAiText와 교사 첨부, 로컬 시험 화면은 직접 호출과 붙여 넣은 글만.
 */
import {generate, type Ask} from './generate';
import {BANK_SCHEMA, bankInput, bankInstructions, bankMaterial, bankMaxTokens, parseBank, planInput, planMaterial} from './plan';
import {readPlan} from './plan-read';
import {StudioInputError, requestInput} from './policy';

export type ReadFiles = (ids: string[]) => Promise<{name: string; text: string}[]>;
export async function runAction(action: string, body: Record<string, unknown>, ask: Ask, files: ReadFiles) {
  if (action === 'generate') return generate(requestInput(body), ask);
  if (action === 'plan') {
    const request = planInput(body);
    const read = request.attachmentIds.length ? await files(request.attachmentIds) : [];
    const {items, parts, total} = await readPlan(planMaterial(read, request.text), ask, String(body.nonce ?? ''));
    // 끝까지 읽혔는지 운영 기록으로 확인한다. 글자 위치와 건수만 남기고 문서 내용은 남기지 않는다.
    if (parts.length > 1) console.info('[pyeongeo-studio] plan parts', JSON.stringify({total, parts, merged: items.length}));
    if (!items.length) throw new StudioInputError('문서에서 수행평가를 찾지 못했어요. 평가 계획표가 들어 있는지 확인하거나 내용을 붙여 넣어 주세요.');
    return {items, parts, total};
  }
  if (action === 'bank') {
    const request = bankInput(body);
    const text = await ask(bankInstructions(), bankMaterial(request), {maxTokens: bankMaxTokens(request.count, request.sentenceBytes), format: {name: 'sentence_bank', schema: BANK_SCHEMA}, nonce: request.nonce ?? ''});
    const sentences = parseBank(text, request.count);
    if (!sentences.length) throw new Error('EMPTY_BANK');
    return {sentences};
  }
  return null;
}
