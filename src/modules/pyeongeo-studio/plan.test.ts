import assert from 'node:assert/strict';
import {assignBank, bankCsv, bankInput, bankMaterial, parseBank, parsePlan, planInput, planMaterial, sentenceBytesFor, sentenceGoal} from './plan';
import {StudioInputError} from './policy';

// 문서 입력: 파일 번호나 20자 이상 글이 있어야 한다.
assert.throws(() => planInput({}), StudioInputError);
assert.deepEqual(planInput({attachmentIds: ['abc', 'bad id!', 'x'.repeat(100)]}).attachmentIds, ['abc']);
assert.equal(planInput({text: '국어 설명하는 글 쓰기 평가 계획\n상: 잘함'}).text.includes('\n'), true);
// 예전에는 4만 자에서 잘랐다. 이제 15만 자까지 그대로 간다(조각 나누기는 plan-read).
assert.ok(planMaterial([{name: 'a.hwp', text: 'x'.repeat(50_000)}], '붙임').length > 50_000);

// 문서 읽기 답: 평가 이름과 성취기준(또는 방법)이 있는 것만, 번호를 붙여서.
{
  const items = parsePlan(JSON.stringify({items: [
    {subject: '국어', title: '설명하는 글 쓰기', standard: '목적과 주제를 고려하여 설명하는 글을 쓴다.', method: '학습지에 개요를 짜고 글을 씀', high: '정확히 씀', mid: '대체로 씀', low: '도움을 받아 씀'},
    {subject: '', title: '', standard: '', method: '', high: '', mid: '', low: ''},
  ]}));
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'p1');
  assert.equal(items[0].criteria.low, '도움을 받아 씀');
  assert.deepEqual(parsePlan('oops'), []);
}

// 문장 은행 요청: 수준 필수, 개수·바이트를 제한 안으로.
{
  const item = {id: 'p1', subject: '국어', title: '설명하는 글 쓰기', standard: '설명하는 글을 쓴다.', method: '개요 학습지', criteria: {high: '정확히', mid: '대체로', low: '도움을 받아'}};
  assert.throws(() => bankInput({item}), StudioInputError);
  assert.throws(() => bankInput({item: {...item, title: ''}, level: 'mid'}), StudioInputError);
  const request = bankInput({item, level: 'low', count: 99, sentenceBytes: 5000});
  assert.equal(request.count, 16);
  assert.equal(request.sentenceBytes, 600);
  const text = bankMaterial(request);
  assert.match(text, /이 수준의 채점 기준: 도움을 받아/);
  assert.match(text, /만들 개수: 16/);
  assert.doesNotMatch(text, /\[\d/);
  assert.deepEqual(parseBank(JSON.stringify({sentences: ['가 함.', '가 함.', ' 나  함. ', '다 함.']}), 2), ['가 함.', '나 함.']);
  assert.equal(sentenceGoal(300).max, 125);
}

// 바이트 나누기: 평가 3건, 900바이트면 문장 하나 298바이트 (사이 공백 2개 몫을 뺀다).
assert.equal(sentenceBytesFor(900, 3), 298);
assert.equal(sentenceBytesFor(900, 12), 150);
assert.equal(sentenceBytesFor(1500, 1), 600);

// 나눠 주기: 같은 수준끼리 겹치지 않고, 평가마다 짝이 바뀐다.
{
  const bank = (prefix: string) => ({high: ['A', 'B', 'C', 'D'].map(x => `${prefix}상${x}`), mid: ['A', 'B', 'C', 'D'].map(x => `${prefix}중${x}`), low: ['A', 'B'].map(x => `${prefix}하${x}`)});
  const items = [{id: 'p1'}, {id: 'p2'}].map(entry => ({...entry, subject: '', title: entry.id, standard: 's', method: '', criteria: {high: '', mid: '', low: ''}}));
  const rows = [{id: '1', level: 'high' as const}, {id: '2', level: 'high' as const}, {id: '3', level: 'mid' as const}, {id: '4', level: 'low' as const}, {id: '5', level: 'low' as const}, {id: '6', level: 'low' as const}];
  const out = assignBank(rows, items, {p1: bank('1'), p2: bank('2')});
  const text = (id: string) => out.find(row => row.id === id)!.text;
  assert.equal(text('1'), '1상A 2상B');
  assert.equal(text('2'), '1상B 2상C');
  assert.equal(text('3'), '1중A 2중B');
  assert.notEqual(text('4').split(' ')[0], text('5').split(' ')[0]);
  assert.equal(text('6').split(' ')[0], '1하A'); // 하 문장이 2개뿐이라 세 번째 학생에서 다시 돈다
  const csv = bankCsv(items, {p1: bank('1')}, value => value.length);
  assert.ok(csv.startsWith('﻿과목,평가,수준,번호,문장,바이트'));
  assert.equal(csv.split('\r\n').length, 1 + 10);
}

console.log('pyeongeo-studio plan: ok');
