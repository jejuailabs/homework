import assert from 'node:assert/strict';
import {DUPLICATE, StudioInputError, isDuplicate, batches, classSimilarity, cosine, inspect, instructions, material, neisBytes, parseResult, parseRoster, requestInput, sharedPhrases, toCsv} from './policy';

const base = {kind: 'subject', band: '5~6', subject: '국어', standards: ['[6국01-01]'], students: [{id: '1', level: 'high', keywords: ['발표'], note: ''}], targetBytes: 900, candidates: 2};

// 입력: 번호·수준·바이트·후보 수를 믿을 수 있는 모양으로.
{
  const value = requestInput({...base, targetBytes: 99999, candidates: 9, students: [{id: '3', level: 'weird', keywords: ['a', 'a', '', 'b'], note: 'x\u0000y'}]});
  assert.equal(value.targetBytes, 1500);
  assert.equal(value.candidates, 3);
  assert.equal(value.students[0].level, 'mid');
  assert.deepEqual(value.students[0].keywords, ['a', 'b']);
  assert.equal(value.students[0].note, 'x y');
  assert.throws(() => requestInput({...base, standards: []}), StudioInputError);
  assert.throws(() => requestInput({...base, students: [{id: '1'}, {id: '1'}]}), StudioInputError);
  assert.throws(() => requestInput({...base, students: [{id: '김민준'}]}), StudioInputError);
  assert.throws(() => requestInput({...base, students: Array.from({length: 41}, (_, i) => ({id: String(i + 1)}))}), StudioInputError);
  assert.doesNotThrow(() => requestInput({...base, kind: 'behavior', standards: []}));
}

// 지시문·재료: 이름은 가지 않고 번호만. 성취기준 코드는 쓰지 않는다.
{
  const request = requestInput(base);
  const text = material(request, [{code: '[6국01-01]', text: '대화의 맥락을 고려하여 숨겨진 의도를 추론하며 듣는다.', level: '추론하며 들을 수 있다.'}], request.students);
  assert.match(text, /id 1 \| 수준 상 \| 초점 [^|]+ \| 키워드 발표/);
  assert.match(text, /분량: 후보마다 338~375자/);
  assert.doesNotMatch(text, /\[6국01-01\]/);
  assert.match(instructions('subject'), /하-words for 상/);
  assert.match(instructions('behavior'), /행동특성 및 종합의견/);
}

// 모델 답 읽기: 요청한 번호만, 후보 수만큼, 빠진 번호는 따로.
{
  const out = parseResult(JSON.stringify({students: [{id: '1', candidates: ['가 함.', '나 함.', '다 함.']}, {id: '9', candidates: ['x']}, {id: '1', candidates: ['중복']}]}), ['1', '2'], 2);
  assert.deepEqual(out.results, [{id: '1', candidates: ['가 함.', '나 함.']}]);
  assert.deepEqual(out.missing, ['2']);
  assert.deepEqual(parseResult('not json', ['1'], 1).missing, ['1']);
  assert.equal(batches(Array.from({length: 17}, (_, i) => i)).length, 3);
}

// 바이트: 한글 3, 공백·숫자 1.
assert.equal(neisBytes('가나 1'), 8);

// 검사
{
  const ctx = {kind: 'subject' as const, level: 'mid' as const, targetBytes: 900, subject: '국어', names: ['김하늘']};
  const rules = (text: string, more = {}) => inspect(text, {...ctx, ...more}).map(item => `${item.severity}:${item.rule}`);
  const good = '대화의 흐름을 살피며 말하는 사람의 생각을 짐작하여 듣는 태도를 보임. 모둠 토의에서 친구의 의견을 정리하여 다시 말하며 대화를 이어 감. 자신의 생각을 근거와 함께 차분하게 말할 수 있음.';
  assert.deepEqual(rules(good, {targetBytes: 400}), []);
  assert.ok(rules('교내 글쓰기 대회에서 수상함.').includes('block:barred'));
  assert.ok(rules('집중력이 부족함.').includes('block:negative'));
  assert.ok(rules('김하늘은 발표를 잘함.').includes('block:name'));
  assert.ok(rules('탁월한 실력을 보임.').includes('warn:inflated'));
  assert.ok(rules('발표를 잘합니다.').includes('warn:ending'));
  assert.ok(rules('정말 잘함!').includes('warn:marks'));
  assert.ok(rules('능숙하게 글을 읽음.', {level: 'low'}).includes('warn:level'));
  assert.ok(rules('도움을 받아 글을 읽음.', {level: 'high'}).includes('warn:level'));
  assert.ok(!rules('도움을 받아 글을 읽음.', {level: 'low'}).includes('warn:level'));
  assert.ok(rules('국어 시간에 발표함.').includes('warn:subject'));
  assert.ok(rules('가'.repeat(400) + '함.').includes('block:bytes'));
  assert.ok(rules('짧게 씀.', {targetBytes: 900}).includes('warn:short'));
  assert.ok(rules('학생은 발표를 잘함.').includes('warn:subject-word'));
  assert.ok(!inspect('교우 관계가 원만함.', {...ctx, kind: 'behavior'}).some(item => item.rule === 'level'));
  assert.deepEqual(inspect('', ctx).map(item => item.rule), ['empty']);
}

// 중복도: 같은 글은 1, 다른 글은 낮게. 4어절 겹침을 찾는다.
{
  const a = '모둠 활동에서 친구의 의견을 경청하며 자신의 생각을 차분하게 말함. 글을 읽고 중심 생각을 찾아 짧게 정리하는 활동에 꾸준히 참여함. 발표할 때 근거를 들어 말하려고 노력함.';
  const b = '모둠 활동에서 친구의 의견을 경청하며 자신의 생각을 분명하게 말함. 글을 읽고 중심 생각을 찾아 짧게 정리하는 활동에 꾸준히 참여함. 발표할 때 까닭을 들어 말하려고 노력함.';
  const c = '수 감각이 좋아 큰 수를 자릿값에 맞게 읽고 쓰는 방법을 설명함.';
  assert.ok(cosine(a, a) > 0.999);
  assert.ok(cosine(a, b) >= DUPLICATE);
  assert.ok(cosine(a, c) < 0.3);
  assert.ok(sharedPhrases(a, b).includes('모둠 활동에서 친구의 의견을'));
  const map = classSimilarity([{id: '1', text: a}, {id: '2', text: b}, {id: '3', text: c}]);
  assert.equal(map.get('1')?.with, '2');
  assert.equal(map.get('3')?.score! < 0.3, true);
  assert.equal(isDuplicate(map.get('1')), true);
  assert.equal(isDuplicate(map.get('3')), false);
  assert.equal(isDuplicate({with: '2', score: 0.8, phrases: Array(8).fill('x')}), true);
}

// 명단 붙여넣기·CSV
{
  assert.deepEqual(parseRoster('1 김하늘\n2번 이바다\n\n3,박솔\t비고'), [{id: '1', name: '김하늘'}, {id: '2', name: '이바다'}, {id: '3', name: '박솔'}]);
  assert.deepEqual(parseRoster('김하늘\n이바다'), [{id: '1', name: '김하늘'}, {id: '2', name: '이바다'}]);
  const csv = toCsv([{id: '1', name: '김하늘', text: '발표를 "잘" 함, 끝.'}]);
  assert.ok(csv.startsWith('﻿번호,이름,평어,바이트'));
  assert.ok(csv.includes('"발표를 ""잘"" 함, 끝."'));
}

console.log('pyeongeo-studio policy: ok');
