import assert from 'node:assert/strict';
import {
  AUDIO_BYTES, FILE_BYTES, assertContent, attachmentInput, attachmentMarker, gridsText, inlineForBerry, kindOfName, lessonDraft, sniff, tidy, timetableDraft, r2Access, r2Opened, r2HasRoom, r2QuotaBytes, R2_DEFAULT_QUOTA_GB,
  BERRY_INLINE_CHARS, BERRY_PAGE_CHARS, BERRY_TEXT_MAX, MAX_PER_MESSAGE, berryMessage, filesWithin, jsonPrefix, STORE_ONLY_NOTE, NOT_READ_NOTE, holdsNoText, keptNote, waitsForReading,
} from './policy';

// Kinds come from the extension; the size limit depends on the kind (recordings get 30MB, everything else 10MB).
assert.equal(kindOfName('시간표.JPG'), 'image');
assert.equal(kindOfName('3월 시간표.hwp'), 'hwp');
assert.equal(kindOfName('수업메모-101500.webm'), 'audio');
assert.equal(kindOfName('virus.exe'), null);
assert.deepEqual(attachmentInput({name: ' 시간표.hwpx ', size: 1200}), {name: '시간표.hwpx', kind: 'hwpx', size: 1200});
assert.equal(kindOfName('계획서.docx'), 'file', 'other documents are kept as originals');
assert.equal(attachmentInput({name: 'a.zip', size: 10}).kind, 'file');
assert.throws(() => attachmentInput({name: 'a.zip', size: 50 * 1024 * 1024 + 1}), /50MB/);
assert.throws(() => attachmentInput({name: 'run.bat', size: 10}), /올릴 수 없어요/);
assert.throws(() => attachmentInput({name: '확장자없음', size: 10}), /올릴 수 없어요/);
assert.throws(() => attachmentInput({name: 'a.pdf', size: 0}), /빈 파일/);
assert.throws(() => attachmentInput({name: 'a.pdf', size: FILE_BYTES + 1}), /10MB/);
assert.equal(attachmentInput({name: 'memo.m4a', size: AUDIO_BYTES}).kind, 'audio', 'a 30MB recording is allowed');
assert.throws(() => attachmentInput({name: 'memo.m4a', size: AUDIO_BYTES + 1}), /30MB/);
assert.equal(attachmentInput({name: '..\..\etc/passwd.txt', size: 5}).name.includes('/'), false, 'path separators never reach a file name');

// The bytes must be what the extension says.
const bytes = (...head: number[]) => Uint8Array.from([...head, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
assert.equal(sniff(bytes(0xff, 0xd8, 0xff)), 'jpeg');
assert.equal(sniff(bytes(0x25, 0x50, 0x44, 0x46)), 'pdf');
assert.equal(sniff(bytes(0xd0, 0xcf, 0x11, 0xe0)), 'cfb');
assert.doesNotThrow(() => assertContent('hwp', bytes(0xd0, 0xcf, 0x11, 0xe0)));
assert.throws(() => assertContent('image', bytes(0x25, 0x50, 0x44, 0x46)), /확장자와 달라요/);
assert.doesNotThrow(() => assertContent('text', bytes(0x41)), 'text and audio are not sniffed');

// Tables become tab-separated rows; several tables carry their names.
assert.equal(gridsText([{name: '표 1', rows: [['', '월', '화'], ['1', '국어 ', ' 수학'], ['', '', '']]}]), '\t월\t화\n1\t국어\t수학');
assert.equal(gridsText([{name: 'A', rows: [['x']]}, {name: 'B', rows: [['y']]}]), '[A]\nx\n\n[B]\ny');
assert.equal(tidy('a\r\nb\u0000\n\n\n\n\nc  '), 'a\nb\n\n\nc');

// What rides along with a Berry message: an even share per file, what short files leave goes to long ones, and a flag when there is more to read.
const inline = inlineForBerry([{id: 'a1', name: '공문.pdf', kind: 'pdf', text: '가'.repeat(5000)}, {id: 'b2', name: '표.xlsx', kind: 'xlsx', text: '짧음'}], 4000);
assert.equal(inline[0].text.length, 3998, 'the short table leaves its share to the document');
assert.deepEqual(inlineForBerry([{id: 'a', name: 'a.pdf', kind: 'pdf', text: '가'.repeat(5000)}, {id: 'b', name: 'b.pdf', kind: 'pdf', text: '나'.repeat(5000)}], 4000).map(file => file.text.length), [2000, 2000]);
assert.deepEqual([inline[0].truncated, inline[0].total_chars, inline[1].truncated, inline[1].kind], [true, 5000, false, '엑셀']);
assert.equal(attachmentMarker([{id: 'a1', name: '공문.pdf'}]), '[첨부: 공문.pdf · a1]');

// A class set of 30 files: every id survives in the stored message, in the request to the brain and in one tool result.
{
  const files = Array.from({length: MAX_PER_MESSAGE}, (_, i) => ({id: `Ab${String(i).padStart(18, '0')}`, name: `${i + 1}번 봄 풍경 그리기 작품 사진 최종 수정본 2026학년도 1학기.jpg`, kind: 'image' as const, text: i < 28 ? '[그림: 나무와 해]' : '표\t값\n'.repeat(3000)}));
  assert.equal(MAX_PER_MESSAGE, 30);
  const message = berryMessage('우리 반 전시실에 넣어 줘', files)!;
  assert.ok(message.length <= BERRY_TEXT_MAX && message.startsWith('우리 반 전시실에 넣어 줘\n'));
  for (const file of files) assert.ok(message.includes(` · ${file.id}]`), `${file.id} is whole`);
  assert.ok(message.includes('.jpg · '), 'a shortened name keeps its extension');
  assert.equal(berryMessage('', files.slice(0, 1)), `붙인 파일을 봐 줘.\n[첨부: ${files[0].name} · ${files[0].id}]`, 'one file keeps its full name');
  assert.ok(berryMessage('가'.repeat(2700), files), 'a long request still fits');
  assert.equal(berryMessage('가'.repeat(3900), files), null, 'never cut in silence: the teacher is asked to shorten');
  assert.equal(berryMessage('안녕', []), '안녕');
  const inline = inlineForBerry(files, BERRY_INLINE_CHARS);
  assert.ok(inline.slice(0, 28).every(file => !file.truncated) && inline[29].text.length > 3000, 'photos are whole and the documents share the rest');
  assert.ok(JSON.stringify({text: message, context: {attachments: inlineForBerry(files, 5000)}}).length < 18_500, 'fits the brain\'s 20,000 character request');
  const rows = filesWithin(files, BERRY_PAGE_CHARS);
  assert.equal(rows.length, 30);
  assert.ok(JSON.stringify(rows).length <= BERRY_PAGE_CHARS && rows[0].text === '[그림: 나무와 해]' && rows[29].truncated);
}
// A page is measured as JSON: a table full of tabs still leaves the reader the way to the next page.
{
  const table = '국어\t수학\n'.repeat(2000), page = jsonPrefix(table.slice(0, BERRY_PAGE_CHARS), BERRY_PAGE_CHARS);
  assert.ok(JSON.stringify(page).length - 2 <= BERRY_PAGE_CHARS && page.length > 3000);
  assert.equal(jsonPrefix('짧은 글', 100), '짧은 글');
}

// Model answers are trimmed to what the screens can hold; nothing outside the grid or without a subject survives.
const table = timetableDraft({slots: [{day: 1, period: 1, subject: ' 국어 ', room: null}, {day: 1, period: 1, subject: '수학'}, {day: 6, period: 1, subject: '체육'}, {day: 2, period: 8, subject: '음악'}, {day: 2, period: 3, subject: '과학', room: '과학실'}, {day: 3, period: 1, subject: ''}], unsure: [{day: 4, period: 2}, {day: 9, period: 9}], note: '목요일 2교시를 확인해 주세요.'});
assert.deepEqual(table.slots, [{day: 1, period: 1, subject: '국어'}, {day: 2, period: 3, subject: '과학', room: '과학실'}]);
assert.deepEqual(table.unsure, [{day: 4, period: 2}]);
assert.deepEqual(timetableDraft('garbage'), {slots: [], unsure: [], note: ''});
const log = lessonDraft({entries: [{period: 3, subject: '국어', unit: '2단원', note: '비유 표현'}, {period: null, subject: '수학', unit: null, note: ''}, {period: 2, subject: '', note: 'x'}, {period: 99, subject: '체육', note: '피구'}]});
assert.deepEqual(log.entries, [{period: 3, subject: '국어', unit: '2단원', note: '비유 표현'}, {subject: '수학', note: ''}, {subject: '체육', note: '피구'}]);
assert.equal(lessonDraft({entries: Array.from({length: 20}, () => ({subject: '국어', note: ''}))}).entries.length, 12);
console.log('attachments policy tests passed');

// R2 switch: off by default, admins first, then listed teachers, then everyone. Students never.
{
  assert.deepEqual(r2Access(undefined), {mode: 'off', teacherUids: []}, 'no switch document = off');
  assert.deepEqual(r2Access({mode: 'weird', teacherUids: ['a', 3, '']}), {mode: 'off', teacherUids: ['a']});
  const off = r2Access({}), admins = r2Access({mode: 'admins'}), listed = r2Access({mode: 'allowlist', teacherUids: ['t1']}), all = r2Access({mode: 'all'});
  assert.equal(r2Opened(off, 'x', 'admin'), false, 'off means nobody, not even admins');
  assert.equal(r2Opened(admins, 'x', 'admin'), true);
  assert.equal(r2Opened(admins, 'x', 'teacher'), false);
  assert.equal(r2Opened(listed, 't1', 'teacher'), true);
  assert.equal(r2Opened(listed, 't2', 'teacher'), false);
  assert.equal(r2Opened(all, 't2', 'teacher'), true);
  assert.equal(r2Opened(all, 's', 'student'), false);
  assert.equal(r2Opened(all, 't2', 'teacher', 'true'), false, 'the kill switch wins');
  assert.equal(r2QuotaBytes(undefined), R2_DEFAULT_QUOTA_GB * 1024 ** 3);
  assert.equal(r2QuotaBytes('0.5'), 512 * 1024 ** 2);
  assert.equal(r2QuotaBytes('-1'), R2_DEFAULT_QUOTA_GB * 1024 ** 3);
  assert.equal(r2HasRoom(10, 5, 15), true);
  assert.equal(r2HasRoom(11, 5, 15), false);
}

// A photo stored without being read can still be read later; a file nobody can read cannot.
assert.equal(keptNote('image'), NOT_READ_NOTE);
assert.equal(keptNote('file'), STORE_ONLY_NOTE);
assert.equal(waitsForReading('image', NOT_READ_NOTE), true);
assert.equal(waitsForReading('image', STORE_ONLY_NOTE), true, 'photos kept before the new note count too');
assert.equal(waitsForReading('file', STORE_ONLY_NOTE), false);
assert.equal(waitsForReading('image', '3월 가정통신문'), false);
assert.ok(holdsNoText(NOT_READ_NOTE) && holdsNoText(STORE_ONLY_NOTE) && !holdsNoText('글'));
// The day a photo was taken travels with a photo only, and only as a real day.
assert.deepEqual(attachmentInput({name: 'a.jpg', size: 10, takenOn: '2026-12-21'}), {name: 'a.jpg', kind: 'image', size: 10, takenOn: '2026-12-21'});
assert.ok(!('takenOn' in attachmentInput({name: 'a.jpg', size: 10, takenOn: '2026-02-30'})) && !('takenOn' in attachmentInput({name: 'a.pdf', size: 10, takenOn: '2026-12-21'})));
