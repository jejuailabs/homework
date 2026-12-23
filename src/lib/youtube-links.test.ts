import test from 'node:test';
import assert from 'node:assert/strict';
import {homeworkVideoIds, linkParts, validYoutubeIds, youtubeId} from './youtube-links';
const A = 'abcdefghijk', B = 'ABC-_678901';
test('youtube addresses of every common shape give the video id', () => {
  for (const url of [`https://youtu.be/${A}?si=xyz`, `https://www.youtube.com/watch?v=${A}&list=PL1&t=30s`, `https://m.youtube.com/watch?app=desktop&v=${A}`, `https://youtube.com/shorts/${A}?feature=share`, `https://www.youtube.com/live/${A}`, `https://www.youtube.com/embed/${A}`, ` youtu.be/${A} `, `www.youtube.com/watch?v=${A}`]) assert.equal(youtubeId(url), A, url);
  for (const url of ['', A, 'https://youtube.com/@channel', 'https://www.youtube.com/playlist?list=PL1', `https://youtube.com.evil.example/watch?v=${A}`, `https://evil.example/watch?v=${A}`, 'javascript:alert(1)', 'https://youtu.be/short']) assert.equal(youtubeId(url), null, url);
});
test('stored ids are checked', () => {
  assert(validYoutubeIds([])); assert(validYoutubeIds([A, B]));
  for (const value of [null, 'x', [A, A], ['../evil/abcd'], [1], Array.from({length: 6}, (_, i) => `abcdefghij${i}`)]) assert(!validYoutubeIds(value));
});
test('addresses in text become links and nothing else changes', () => {
  const text = `영상 https://youtu.be/${A}를 보고 (www.example.com/a) 쓰기.\njavascript:alert(1) me@www.example.com https://ko.wikipedia.org/wiki/A_(b).`;
  const parts = linkParts(text);
  assert.equal(parts.map(part => part.text).join(''), text);
  assert.deepEqual(parts.flatMap(part => part.href ?? []), [`https://youtu.be/${A}`, 'https://www.example.com/a', 'https://ko.wikipedia.org/wiki/A_(b)']);
  assert.deepEqual(linkParts(''), []); assert.deepEqual(linkParts('그냥 글'), [{text: '그냥 글'}]);
});
test('added videos come first and repeats are dropped', () => {
  assert.deepEqual(homeworkVideoIds([B], `https://youtu.be/${A} https://youtu.be/${B} https://example.com`), [B, A]);
  assert.deepEqual(homeworkVideoIds(undefined, undefined), []);
});
