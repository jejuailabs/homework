import assert from 'node:assert/strict';
import {countHalls, coverBatches, hallScreen, findRooms, monthDrawers, monthSections, readHallQuery, readQuestion, roomsOfMonth, schoolMonths, schoolYear, schoolYears, writeHallQuery} from './hall-index';

const row = (id: string, createdAt: string, more = {}) => ({id, title: `전시 ${id}`, description: '', classId: 'c1', className: '3학년 1반', status: 'open', tags: [], createdAt, source: 'direct' as const, artworkCount: 1, approvedCount: 1, ...more});
const rows = [
  row('a', '2026-04-10T03:00:00Z', {title: '봄꽃 그리기', tags: ['봄', '미술'], source: 'homework', approvedCount: 20}),
  row('b', '2026-04-30T16:00:00Z', {title: '가족'}), // 1 May in Seoul
  row('c', '2027-01-05T03:00:00Z', {title: '겨울 나무', classId: 'c2'}),
];
assert.equal(schoolYear('2027-02'), 2026);
assert.equal(schoolYear('2027-03'), 2027);
assert.deepEqual([schoolMonths(2026)[0], schoolMonths(2026)[9], schoolMonths(2026)[11]], ['2026-03', '2026-12', '2027-02']);
assert.deepEqual(schoolYears(rows), [2026]);
const drawers = monthDrawers(rows, 2026);
assert.equal(drawers.length, 12);
assert.deepEqual(drawers[1], {month: '2026-04', label: '4월', total: 1, homework: 1, direct: 0});
assert.equal(drawers[2].total, 1, 'Seoul time decides the month');
assert.equal(roomsOfMonth(rows, '2026-05')[0].id, 'b');
assert.deepEqual(findRooms(rows, {}).map(item => item.id), ['c', 'b', 'a']);
assert.deepEqual(findRooms(rows, {sort: 'title'}).map(item => item.id), ['b', 'c', 'a']);
assert.deepEqual(findRooms(rows, {sort: 'works'})[0].id, 'a');
assert.deepEqual(findRooms(rows, {source: 'homework', from: '2026-04', to: '2026-04'}).map(item => item.id), ['a']);
assert.deepEqual(monthSections(Array.from({length: 51}, (_, i) => i)).map(part => part.length), [50, 1]);
assert.equal(monthSections([]).length, 1);

const query = readHallQuery(new URLSearchParams('q=봄&tags=미술,봄&source=homework&month=2026-04&view=courtyard&sort=title'));
assert.deepEqual(readHallQuery(new URLSearchParams(writeHallQuery(query))), query);
assert.equal(readHallQuery(new URLSearchParams('source=x&month=2026-13&view=zz&sort=q')).view, 'drawers');
assert.equal(readHallQuery(new URLSearchParams('month=2026-13')).month, '');

const classes = [{id: 'c1', name: '3학년 1반'}, {id: 'c2', name: '3학년 2반'}], tags = ['봄', '미술', '가족'];
const ask = (text: string) => readQuestion(text, '2026-12-23', classes, tags);
assert.deepEqual(ask('4월에 숙제로 받은 봄 그림 찾아줘'), {q: '', tags: ['봄', '미술'], from: '2026-04', to: '2026-04', classId: '', source: 'homework'});
assert.deepEqual(ask('3학년 2반이 직접 만든 가족 전시'), {q: '', tags: ['가족'], from: '', to: '', classId: 'c2', source: 'direct'});
assert.deepEqual([ask('3월부터 5월까지').from, ask('3월부터 5월까지').to], ['2026-03', '2026-05']);
assert.deepEqual([ask('지난달 전시').from, ask('2학기 숙제').to, ask('1월 전시').from], ['2026-11', '2027-02', '2027-01']);
const ids = Array.from({length: 97}, (_, i) => `r${i}`);
assert.deepEqual(coverBatches(ids).map(batch => batch.length), [50, 47], 'a full 50-room section is one call and nothing is dropped');
assert.deepEqual(coverBatches(ids).flat(), ids);
assert.deepEqual(coverBatches([]), []);
const themed = [row('s', '2026-12-01T03:00:00Z', {theme: 'saturn'}), row('w', '2026-12-02T03:00:00Z', {theme: 'wall-white'}), row('f', '2026-12-03T03:00:00Z', {theme: 'forest'}), row('o', '2026-12-04T03:00:00Z')];
assert.deepEqual(countHalls(themed), [{kind: 'cozy', count: 2}, {kind: 'stone', count: 1}, {kind: 'saturn', count: 1}], 'colours, one-wall looks and unthemed rooms count for their hall');
assert.deepEqual(findRooms(themed, {hall: 'cozy'}).map(item => item.id), ['o', 'f']);
assert.equal(readHallQuery(new URLSearchParams('hall=nope')).hall, '');
assert.deepEqual(['', 'classId=c1', 'view=drawers', 'archive=1&tags=봄', 'month=2026-12&view=courtyard', 'view=list', 'manage=1', 'exhibition=x'].map(text => hallScreen(new URLSearchParams(text))), ['drawers', 'drawers', 'drawers', 'drawers', 'inside', 'inside', 'manage', 'drawers']);
assert.equal(readQuestion('12월 포근한 미술실 숙제', '2026-12-23').hall, 'cozy');
assert.equal(readQuestion('토성 고리 회랑', '2026-12-23').hall, 'saturn');
assert.equal(readQuestion('바다 그림', '2026-12-23').hall, undefined, 'a topic word is not a hall');
console.log('Hall index tests passed');
