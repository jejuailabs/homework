import assert from 'node:assert/strict';
import {MAX_PLAN_ITEMS, PLAN_CHUNK, mergePlanItems, parsePlan, planChunks, planInput, planMaterial} from './plan';
import {readPlan} from './plan-read';

// 전과목 통합 계획: 9과목 30평가, 평가마다 기준안 뒤에 긴 학습지(빈칸 양식)가 붙어 5만 자를 넘는다.
const SUBJECTS: [string, number][] = [['국어', 5], ['사회', 3], ['도덕', 2], ['수학', 5], ['과학', 3], ['체육', 3], ['음악', 3], ['미술', 3], ['영어', 3]];
const plan = SUBJECTS.flatMap(([subject, count]) => Array.from({length: count}, (_, index) => ({subject, title: `${subject} ${index + 1}단원 평가 활동`})));
const worksheet = (n: number) => Array.from({length: 26}, (_, line) => `${n}-${line + 1}. 학습지 문제: 다음 빈칸에 알맞은 말을 쓰시오. ( __________ ) ( __________ )`).join('\n');
const document = plan.map((item, index) => [
  `[평가 ${index + 1}] 과목: ${item.subject} | 평가: ${item.title}`,
  `성취기준: ${item.title}의 핵심 내용을 이해하고 자신의 말로 설명한다.`,
  `평가 방법: 학습지에 정리하고 발표함.`,
  `채점 기준 상: 정확하고 자세하게 설명함. 중: 대체로 설명함. 하: 도움을 받아 설명함.`,
  '',
  worksheet(index + 1),
].join('\n')).join('\n\n');
assert.equal(plan.length, 30);
assert.ok(document.length > 50_000, `시험 문서가 5만 자를 넘어야 한다: ${document.length}`);

// 조각: 2만 5천 자 이하, 앞뒤가 겹치고, 처음부터 끝까지 빈틈없이 덮는다. 조각은 줄 첫머리에서 시작한다.
const chunks = planChunks(document);
assert.ok(chunks.length >= 2);
assert.equal(chunks[0].from, 0);
assert.equal(chunks.at(-1)!.to, document.length);
for (let index = 0; index < chunks.length; index++) {
  assert.ok(chunks[index].text.length <= PLAN_CHUNK);
  assert.equal(chunks[index].text, document.slice(chunks[index].from, chunks[index].to));
  if (index) {
    assert.ok(chunks[index].from < chunks[index - 1].to, '앞 조각과 겹친다');
    assert.ok(chunks[index - 1].to - chunks[index].from <= 1_000, '겹침은 1천 자 이하');
    assert.equal(document[chunks[index].from - 1], '\n');
  }
}

// 가짜 모델: 조각에 보이는 평가를 돌려준다. 채점 기준 줄이 잘린 평가는 기준을 비워 둔다(경계에 걸린 평가).
// 둘째 조각부터는 평가 이름에 조사를 붙여(“평가를 활동”) 정규화 병합을 시험한다.
function fakeAsk(options: {failOnce?: number; seen?: Map<string, number>; calls?: {material: string; nonce: string}[]} = {}) {
  let failed = false;
  return async (_instructions: string, material: string, settings: {nonce: string}) => {
    options.calls?.push({material, nonce: settings.nonce});
    const index = chunks.findIndex(chunk => material.endsWith(chunk.text));
    if (options.failOnce === index && !failed) {failed = true; throw new Error('busy');}
    const items = [...material.matchAll(/\[평가 (\d+)\] 과목: (\S+) \| 평가: ([^\n]+)\n([^]*?)(?=\n\n|$)/g)].map(match => {
      const complete = /하: [^\n]+/.test(match[4]);
      options.seen?.set(match[3], (options.seen.get(match[3]) ?? 0) + 1);
      return {subject: match[2], title: index > 0 ? match[3].replace(' 평가 ', ' 평가를 ') : match[3], standard: /성취기준: ([^\n]+)/.exec(match[4])?.[1] ?? '',
        method: '학습지', high: complete ? '정확함' : '', mid: complete ? '대체로' : '', low: complete ? '도움을 받아' : ''};
    });
    return JSON.stringify({items});
  };
}

await (async () => {
  // 30건 모두, 문서 순서대로, p1…p30, 끝 구간(영어)까지.
  const seen = new Map<string, number>(), calls: {material: string; nonce: string}[] = [];
  const result = await readPlan(document, fakeAsk({seen, calls}), 'n1');
  assert.equal(calls.length, chunks.length);
  assert.equal(result.items.length, 30);
  assert.deepEqual(result.items.map(item => item.id), plan.map((_, index) => `p${index + 1}`));
  assert.deepEqual(result.items.map(item => item.subject), plan.map(item => item.subject));
  assert.equal(result.items.at(-1)!.subject, '영어');
  assert.equal(result.parts.at(-1)!.to, document.length);
  assert.equal(result.total, document.length);
  for (const [subject, count] of SUBJECTS) assert.equal(result.items.filter(item => item.subject === subject).length, count);
  // 경계에 걸려 두 조각에서 읽힌 평가가 있고, 한 건으로 합쳐지며 더 채워진 쪽(채점 기준 있는 쪽)이 남는다.
  assert.ok([...seen.values()].some(count => count > 1), '겹침 구간에서 두 번 읽힌 평가가 있어야 한다');
  assert.ok(result.items.every(item => item.criteria.low === '도움을 받아'));
  assert.equal(new Set(calls.map(call => call.nonce)).size, calls.length);

  // 한 조각이 실패하면 그 조각만 다시 읽는다.
  const retryCalls: {material: string; nonce: string}[] = [];
  const retried = await readPlan(document, fakeAsk({failOnce: 1, calls: retryCalls}), 'n2');
  assert.equal(retried.items.length, 30);
  assert.equal(retryCalls.length, chunks.length + 1);
  assert.ok(retried.parts.every(part => part.items !== null));

  // 모든 조각이 끝내 실패하면 첫 실패 이유를 그대로 알린다.
  await assert.rejects(readPlan(document, async () => {throw new Error('AI_RATE_LIMIT');}, 'n3'), /AI_RATE_LIMIT/);

  // 잘린 JSON은 실패로 보고 다시 읽는다.
  let broken = true;
  const healed = await readPlan('국어 설명하는 글 쓰기 평가 계획입니다.', async () => {if (broken) {broken = false; return '{"items":[{"subj';} return JSON.stringify({items: [{subject: '국어', title: '글쓰기', standard: '쓴다', method: '', high: '', mid: '', low: ''}]});}, 'n4');
  assert.equal(healed.items.length, 1);

  // 짧은 문서는 예전처럼 한 번만, 원문 그대로, 받은 nonce 그대로 부른다.
  const short = '국어 설명하는 글 쓰기\n성취기준: 설명하는 글을 쓴다.\n상: 잘함';
  const shortCalls: {material: string; nonce: string}[] = [];
  const single = await readPlan(short, async (_i, material, settings) => {shortCalls.push({material, nonce: settings.nonce}); return JSON.stringify({items: [
    {subject: '국어', title: '설명하는 글 쓰기', standard: '설명하는 글을 쓴다.', method: '', high: '잘함', mid: '', low: ''},
    {subject: '국어', title: '설명하는 글 쓰기', standard: '다른 단원', method: '', high: '', mid: '', low: ''},
  ]});}, 'same');
  assert.deepEqual(shortCalls, [{material: short, nonce: 'same'}]);
  // 한 조각 안의 같은 이름은 합치지 않는다 → 예전 parsePlan 결과와 같다.
  assert.deepEqual(single.items, parsePlan(JSON.stringify({items: [
    {subject: '국어', title: '설명하는 글 쓰기', standard: '설명하는 글을 쓴다.', method: '', high: '잘함', mid: '', low: ''},
    {subject: '국어', title: '설명하는 글 쓰기', standard: '다른 단원', method: '', high: '', mid: '', low: ''},
  ]})));
  assert.equal(single.parts.length, 1);
})();

// 붙여 넣은 5만 자, 파일 4만 6천 자는 잘리지 않는다. 합쳐 15만 자를 넘을 때만 나눠 자른다.
assert.equal(planInput({text: document}).text.length, document.trim().length);
assert.ok(planMaterial([{name: '3학년 2학기 수행평가.hwp', text: document}], '').endsWith(document.slice(-200)));
assert.ok(planMaterial([1, 2, 3].map(n => ({name: `${n}.hwp`, text: 'x'.repeat(80_000)})), '').length < 151_000);

// 60건 상한, 30건은 모두.
const rows = (count: number) => JSON.stringify({items: Array.from({length: count}, (_, index) => ({subject: '수학', title: `평가 ${index + 1}`, standard: '기준', method: '', high: '', mid: '', low: ''}))});
assert.equal(parsePlan(rows(30)).length, 30);
assert.equal(parsePlan(rows(70)).length, MAX_PLAN_ITEMS);
assert.equal(mergePlanItems([parsePlan(rows(40)), parsePlan(rows(70)).slice(40)]).length, MAX_PLAN_ITEMS);

// 정규화: 공백·괄호·조사 차이는 같은 평가, 과목이 다르면 다른 평가, 한쪽 과목이 비면 이름으로 합친다.
{
  const item = (subject: string, title: string, standard = '기준') => ({id: 'x', subject, title, standard, method: '', criteria: {high: '', mid: '', low: ''}});
  assert.equal(mergePlanItems([[item('국어', '설명하는 글 쓰기')], [item('국어과', '(설명하는) 글을 쓰기', '더 긴 성취기준 문장')]]).length, 1);
  assert.equal(mergePlanItems([[item('국어', '설명하는 글 쓰기')], [item('국어과', '(설명하는) 글을 쓰기', '더 긴 성취기준 문장')]])[0].standard, '더 긴 성취기준 문장');
  assert.equal(mergePlanItems([[item('국어', '발표하기')], [item('영어', '발표하기')]]).length, 2);
  assert.equal(mergePlanItems([[item('', '발표하기')], [item('영어', '발표하기')]])[0].subject, '영어');
}

console.log('pyeongeo-studio plan-read: ok');
