import test from 'node:test';
import assert from 'node:assert/strict';
import {checkMaterialDraft, formatOf, parseMaterial, parseMaterialBody, readingMinutes, safeFileName, sizeLabel, splitPromptReply} from './materials';

const key = (name: string) => `blog-materials/abcdef1234/${name}`;

test('materials: parses a stored material and keeps keys apart from public facts', () => {
  const parsed = parseMaterial({oneLiner: '학기 초 규칙 세우기 활동지', format: 'PDF', fileName: '학급 규칙.pdf', size: 120_000, pages: 4, grades: ['3학년', '4학년'], subjects: ['창체'], fileKey: key('rules.pdf'), thumbKey: key('thumb.webp'), previewKeys: [key('p1.webp'), 'evil/../x', key('p2.webp')], downloads: 12});
  assert.ok(parsed);
  assert.equal(parsed.info.previews, 2);
  assert.equal(parsed.info.thumb, true);
  assert.equal(parsed.info.pages, 4);
  assert.equal(parsed.info.downloads, 12);
  assert.equal('fileKey' in parsed.info, false);
  assert.deepEqual(parsed.files.previewKeys, [key('p1.webp'), key('p2.webp')]);
});

test('materials: rejects off-shape documents', () => {
  assert.equal(parseMaterial(null), null);
  assert.equal(parseMaterial({oneLiner: 'x', format: 'EXE', fileName: 'a.exe', size: 1, fileKey: key('a.exe')}), null);
  assert.equal(parseMaterial({oneLiner: '한 줄', format: 'PDF', fileName: 'a.pdf', size: 1, fileKey: 'other/a.pdf'}), null);
  assert.equal(parseMaterial({oneLiner: '한 줄', format: 'PDF', fileName: 'a.pdf', size: 0, fileKey: key('a.pdf')}), null);
});

test('materials: body text becomes sections, steps, tips and FAQ', () => {
  const body = parseMaterialBody([
    '서론은 소제목 전이라 버립니다.',
    '## 이런 고민 있으시죠?',
    '학기 초마다 규칙을 새로 만들기 번거롭습니다.',
    '두 줄이 한 문단으로',
    '',
    '두 번째 문단',
    '## 쓰는 방법',
    '1. 활동지를 나눠 줍니다.',
    '- 모둠별로 씁니다.',
    '팁: 첫 주에 하세요.',
    'Q: 몇 학년용인가요?',
    'A: 3~6학년에 맞습니다.',
    '질문: 한글 파일도 있나요?',
    '답: 네, HWPX로 드립니다.',
  ].join('\n'));
  assert.equal(body.sections.length, 2);
  assert.deepEqual(body.sections[0].body, ['학기 초마다 규칙을 새로 만들기 번거롭습니다. 두 줄이 한 문단으로', '두 번째 문단']);
  assert.deepEqual(body.sections[1].steps, ['활동지를 나눠 줍니다.', '모둠별로 씁니다.']);
  assert.equal(body.sections[1].tip, '첫 주에 하세요.');
  assert.equal(body.faq.length, 2);
  assert.ok(readingMinutes(body, '요약') >= 2);
});

test('materials: draft check names what is missing', () => {
  const body = parseMaterialBody('## 하나\n문단\n## 둘\n문단\nQ: a\nA: b\nQ: c\nA: d');
  const ok = checkMaterialDraft({title: '학급 규칙 활동지 무료 다운로드', description: '학기 초 학급 규칙을 아이들과 함께 정하는 활동지입니다. 3~6학년이 모둠별로 쓰고 교실에 바로 붙일 수 있게 4쪽으로 구성했습니다.', summary: '학급 규칙 활동지는 아이들이 직접 규칙을 정하게 돕는 4쪽 자료입니다.', keywords: ['학급 규칙', '학기 초'], body});
  assert.deepEqual(ok, []);
  const bad = checkMaterialDraft({title: '짧음', description: '짧음', summary: '짧음', keywords: [], body: parseMaterialBody('')});
  assert.ok(bad.length >= 5);
});

test('materials: file helpers', () => {
  assert.equal(formatOf('규칙.HWPX'), 'HWPX');
  assert.equal(formatOf('photo.jpeg'), 'JPG');
  assert.equal(formatOf('run.exe'), null);
  assert.equal(sizeLabel(512), '1KB');
  assert.equal(sizeLabel(1_572_864), '1.5MB');
  assert.equal(safeFileName('../a/b:"c".pdf'), '..abc.pdf');
});

test('materials: AI reply splits into form boxes and body', () => {
  const {fields, body} = splitPromptReply('제목: 학급 규칙 활동지\n한 줄 설명: 첫 주에 쓰는 규칙 활동지\n검색어: 학급 규칙, 학기 초\n\n## 고민\n문단');
  assert.equal(fields.title, '학급 규칙 활동지');
  assert.equal(fields.keywords, '학급 규칙, 학기 초');
  assert.equal(body, '## 고민\n문단');
});
