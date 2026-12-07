import assert from 'node:assert/strict';
import {OFFTOPIC_REPLY, ReadingInputError, acceptableReply, asksToWriteForThem, bookInput, bookPatch, bookmarkInput, entryInput, homeworkText, maskPersonal, obviousOffTopic, parseBerryOutput, quoteInput, readSettings, safetyConcern, seoulToday, settingsInput} from './policy';

const today = '2026-12-02';
assert.equal(seoulToday(Date.parse('2026-12-01T16:00:00Z')), '2026-12-02', 'Korean midnight');

// Books
assert.deepEqual(bookInput({title: ' 마당을 나온 암탉 ', author: '황선미', totalPages: '196'}, today), {title: '마당을 나온 암탉', author: '황선미', totalPages: 196, startedOn: today});
assert.throws(() => bookInput({title: ''}, today), ReadingInputError);
assert.throws(() => bookInput({title: 'x', totalPages: 0}, today), /쪽수/);
assert.throws(() => bookInput({title: 'x', startedOn: '2026-12-03'}, today), /오늘/, 'no future start');
assert.throws(() => bookInput({title: 'x', startedOn: '2026-02-30'}, today), /날짜/);
assert.deepEqual(bookPatch({status: 'done'}, today), {status: 'done', finishedOn: today});
assert.deepEqual(bookPatch({status: 'reading'}, today), {status: 'reading', finishedOn: null});
assert.throws(() => bookPatch({status: 'lost'}, today), ReadingInputError);

// Entries
assert.deepEqual(entryInput({kind: 'feeling', text: '슬펐다', pageFrom: 10}, today), {date: today, pageFrom: 10, pageTo: 10, kind: 'feeling', text: '슬펐다'});
assert.throws(() => entryInput({kind: 'feeling', text: 'x', pageFrom: 20, pageTo: 10}, today), /끝 쪽/);
assert.throws(() => entryInput({kind: 'essay', text: 'x'}, today), /기록 종류/);
assert.equal(entryInput({kind: 'feeling', text: '  ', audioId: 'abc'}, today).text, '(목소리로 남긴 기록)', 'voice-only record');
assert.equal(entryInput({kind: 'feeling', text: '들은 대로', audioId: 'abc'}, today).text, '들은 대로');
assert.throws(() => entryInput({kind: 'feeling', text: ''}, today), ReadingInputError, 'text needed without a recording');
assert.throws(() => entryInput({kind: 'summary', text: 'a'.repeat(2001)}, today), /2000/);
assert.equal(entryInput({kind: 'summary', text: 'a\u0000b\r\nc'}, today).text, 'ab\nc');

// Quotes and bookmarks
assert.equal(quoteInput({text: '나는 나야'}).style, 'sunny');
assert.throws(() => quoteInput({text: 'x', style: 'neon'}), ReadingInputError);
assert.throws(() => bookmarkInput({note: 'x'}), /쪽/);

// Settings: berry and sharing never outlive the shelf
assert.deepEqual(settingsInput({enabled: false}, {enabled: true, berry: true, share: true, berryDailyLimit: 15}), {enabled: false, berry: false, share: false, berryDailyLimit: 15});
assert.throws(() => settingsInput({berryDailyLimit: 100}, readSettings({})), /3~40/);
assert.deepEqual(readSettings({berry: true, share: true}), {enabled: false, berry: false, share: false, berryDailyLimit: 15}, 'stored switches need the shelf on');
assert.equal(readSettings(undefined).enabled, false, 'off by default');

// Homework text
assert.equal(homeworkText({title: '책', author: ''}, [{date: today, pageFrom: 3, pageTo: 9, kind: 'summary', text: '줄거리'}]), `📖 책\n\n[${today} 3~9쪽 · 요약]\n줄거리`);

// Guardrails
for (const risky of ['요즘 죽고 싶어', '아빠가 나를 때렸어', '반에서 왕따 당해', '사라지고 싶다']) assert.ok(safetyConcern(risky), risky);
for (const fine of ['주인공이 죽어서 슬펐어', '왕자가 용을 물리쳤어', '잎싹이 너무 불쌍해']) assert.equal(safetyConcern(fine), null, fine);
assert.ok(obviousOffTopic('수학 문제 풀어줘'));
assert.ok(obviousOffTopic('로블록스 하는 법'));
assert.ok(!obviousOffTopic('주인공은 왜 마당을 나왔을까?'));
assert.ok(asksToWriteForThem('독후감 대신 써줘'));
assert.ok(asksToWriteForThem('요약 만들어 줘'));
assert.ok(!asksToWriteForThem('요약하는 방법이 궁금해'));
assert.equal(maskPersonal('내 번호 010-1234-5678, a.b@c.com, 101동 202호'), '내 번호 [가림], [가림], [가림]');
assert.ok(acceptableReply('그 장면 정말 슬펐겠다. 너라면 어떻게 했을 것 같아?'));
assert.ok(!acceptableReply('여기 봐 https://x.com'));
assert.ok(!acceptableReply('가. 나. 다. 라. 마. 바. 사.'), 'essay-like replies are dropped');
assert.ok(!acceptableReply(''));
assert.deepEqual(parseBerryOutput('{"on_topic":false,"reply":""}'), {onTopic: false, reply: ''});
assert.equal(parseBerryOutput('not json'), null);
assert.ok(OFFTOPIC_REPLY.includes('책'));

console.log('reading-log policy: ok');
