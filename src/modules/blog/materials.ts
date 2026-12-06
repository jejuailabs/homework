// Blog 자료실: pure helpers shared by the public pages, the admin form and tests.
// A material is a blog post (section "materials") plus a downloadable file kept in R2.

export const MATERIAL_FORMATS = ['PDF', 'HWPX', 'HWP', 'PPTX', 'DOCX', 'XLSX', 'ZIP', 'PNG', 'JPG'] as const;
export type MaterialFormat = (typeof MATERIAL_FORMATS)[number];

export const MATERIAL_GRADES = ['1학년', '2학년', '3학년', '4학년', '5학년', '6학년', '전 학년'] as const;
export const MATERIAL_FILE_BYTES = 200 * 1024 * 1024;
export const MATERIAL_IMAGE_BYTES = 8 * 1024 * 1024;
export const MATERIAL_PREVIEWS = 4;

/** Public facts about a material (no storage keys: those stay on the server). */
export type MaterialInfo = {
  /** One line under the title on cards and the article header. */
  oneLiner: string;
  format: MaterialFormat;
  fileName: string;
  size: number;
  pages?: number;
  grades: string[];
  subjects: string[];
  /** Thumbnail exists (served at /blog/thumb/{slug}/0). */
  thumb: boolean;
  /** Preview image count (served at /blog/thumb/{slug}/1..n). */
  previews: number;
  downloads: number;
};

/** Where the bytes live in R2. Kept apart from MaterialInfo so pages never send keys to the browser. */
export type MaterialFiles = {fileKey: string; thumbKey?: string; previewKeys: string[]};

export const thumbPath = (slug: string, index = 0) => `/blog/thumb/${slug}/${index}`;

export function formatOf(fileName: string): MaterialFormat | null {
  const ext = fileName.split('.').pop()?.toUpperCase() ?? '';
  const value = ext === 'JPEG' ? 'JPG' : ext;
  return (MATERIAL_FORMATS as readonly string[]).includes(value) ? value as MaterialFormat : null;
}

export function sizeLabel(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** File name for the Content-Disposition header: keeps Korean, drops path and control characters. */
export function safeFileName(name: string) {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return cleaned || 'material';
}

const str = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const strings = (v: unknown, max = 12) => Array.isArray(v) ? v.filter(x => str(x, 40)).map(x => String(x).trim()).slice(0, max) : [];
const KEY = /^blog-materials\/[A-Za-z0-9_-]{8,64}\/[^/]{1,160}$/;

/** Reads the `material` field of a blogPosts document. Anything off-shape returns null so the page skips it. */
export function parseMaterial(v: unknown): {info: MaterialInfo; files: MaterialFiles} | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  const format = typeof m.format === 'string' && (MATERIAL_FORMATS as readonly string[]).includes(m.format) ? m.format as MaterialFormat : null;
  if (!format || !str(m.oneLiner, 120) || !str(m.fileName, 160) || !str(m.fileKey, 300) || !KEY.test(String(m.fileKey))) return null;
  const size = Number(m.size);
  if (!Number.isFinite(size) || size <= 0 || size > MATERIAL_FILE_BYTES) return null;
  const thumbKey = str(m.thumbKey, 300) && KEY.test(String(m.thumbKey)) ? String(m.thumbKey) : undefined;
  const previewKeys = Array.isArray(m.previewKeys) ? m.previewKeys.filter(k => typeof k === 'string' && KEY.test(k)).slice(0, MATERIAL_PREVIEWS) as string[] : [];
  const pages = Number(m.pages);
  return {
    info: {
      oneLiner: String(m.oneLiner).trim(),
      format,
      fileName: safeFileName(String(m.fileName)),
      size,
      ...(Number.isInteger(pages) && pages > 0 && pages < 1000 ? {pages} : {}),
      grades: strings(m.grades, 7),
      subjects: strings(m.subjects, 6),
      thumb: !!thumbKey,
      previews: previewKeys.length,
      downloads: Number.isInteger(m.downloads) && Number(m.downloads) > 0 ? Number(m.downloads) : 0,
    },
    files: {fileKey: String(m.fileKey), ...(thumbKey ? {thumbKey} : {}), previewKeys},
  };
}

export type ParsedBody = {
  sections: {heading: string; body: string[]; steps?: string[]; tip?: string}[];
  faq: {q: string; a: string}[];
};

/**
 * The admin pastes the article as light text (what an AI chat writes back):
 *   ## 소제목            → new section
 *   - 단계 / 1. 단계      → numbered steps of that section
 *   팁: …               → the section's tip
 *   Q: … / A: …         → FAQ (anywhere)
 *   anything else        → paragraphs (blank line splits paragraphs)
 */
export function parseMaterialBody(text: string): ParsedBody {
  const sections: ParsedBody['sections'] = [], faq: ParsedBody['faq'] = [];
  let current: ParsedBody['sections'][number] | null = null, paragraph: string[] = [], question = '';
  const flush = () => {
    if (paragraph.length && current) current.body.push(paragraph.join(' '));
    paragraph = [];
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {flush(); continue;}
    const heading = /^#{2,3}\s+(.+)$/.exec(line);
    if (heading) {flush(); current = {heading: heading[1].trim().slice(0, 120), body: []}; sections.push(current); continue;}
    const q = /^(?:Q|질문)\s*[:.]\s*(.+)$/i.exec(line);
    if (q) {flush(); question = q[1].trim(); continue;}
    const a = /^(?:A|답)\s*[:.]\s*(.+)$/i.exec(line);
    if (a && question) {faq.push({q: question.slice(0, 300), a: a[1].trim().slice(0, 1500)}); question = ''; continue;}
    if (!current) continue;
    const tip = /^(?:팁|tip)\s*[:：]\s*(.+)$/i.exec(line);
    if (tip) {flush(); current.tip = tip[1].trim(); continue;}
    const step = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line);
    if (step) {flush(); (current.steps ??= []).push(step[1].trim()); continue;}
    paragraph.push(line);
  }
  flush();
  return {sections: sections.filter(s => s.body.length || s.steps?.length), faq};
}

/** Reading time from the article text (Korean ≈ 500 characters a minute), at least 2 minutes. */
export function readingMinutes(body: ParsedBody, summary: string) {
  const chars = summary.length + body.sections.reduce((n, s) => n + s.heading.length + s.body.join('').length + (s.steps ?? []).join('').length + (s.tip ?? '').length, 0) + body.faq.reduce((n, f) => n + f.q.length + f.a.length, 0);
  return Math.max(2, Math.round(chars / 500));
}

/** Problems that would make the page weak for search; the admin form shows them before publishing. */
export function checkMaterialDraft(d: {title: string; description: string; summary: string; keywords: string[]; body: ParsedBody}) {
  const problems: string[] = [];
  if (d.title.length < 8 || d.title.length > 60) problems.push('제목은 8~60자로 써 주세요.');
  if (d.description.length < 50 || d.description.length > 160) problems.push('검색 설명은 50~160자로 써 주세요.');
  if (d.summary.length < 20 || d.summary.length > 300) problems.push('핵심 요약은 20~300자로 써 주세요.');
  if (d.keywords.length < 2) problems.push('검색어를 2개 이상 넣어 주세요.');
  if (d.body.sections.length < 2) problems.push('본문에 "## 소제목"으로 시작하는 단락을 2개 이상 넣어 주세요.');
  if (d.body.faq.length < 2) problems.push('자주 묻는 질문(Q:/A:)을 2개 이상 넣어 주세요.');
  const main = d.keywords[0];
  if (main && !d.title.includes(main) && !d.summary.includes(main)) problems.push(`첫 번째 검색어 "${main}"를 제목이나 핵심 요약에 넣어 주세요.`);
  return problems;
}

/** Prompt the admin copies into an AI chat; the reply pastes straight into the form. */
export function materialPrompt(subject: string) {
  return [
    `초등 선생님이 내려받아 바로 쓰는 자료 "${subject || '(자료 이름)'}"를 소개하는 블로그 글을 써 줘.`,
    '검색(네이버·구글)과 AI 답변에 잘 잡히도록, 선생님이 실제로 검색할 말을 소제목과 첫 문장에 자연스럽게 넣어 줘.',
    '아래 형식 그대로, 다른 말 없이 써 줘.',
    '',
    '제목: (8~60자, 핵심 검색어 포함)',
    '한 줄 설명: (40자 안팎, 카드에 보일 문장)',
    '검색 설명: (80~150자)',
    '핵심 요약: (질문에 바로 답하는 1~2문장)',
    '검색어: (쉼표로 5~8개, 첫 번째가 핵심 검색어)',
    '',
    '## (이 자료가 필요한 순간 — 선생님의 고민으로 시작)',
    '(문단 2개)',
    '## (자료 구성 — 몇 쪽, 무엇이 들어 있는지)',
    '- (구성 1)',
    '- (구성 2)',
    '## (수업·업무에서 쓰는 방법)',
    '1. (단계)',
    '2. (단계)',
    '팁: (한 문장)',
    '## (함께 쓰면 좋은 활동이나 도구)',
    '(문단 1~2개)',
    '',
    'Q: (선생님이 자주 묻는 질문)',
    'A: (2~3문장 답)',
    '(Q/A 3~5개)',
  ].join('\n');
}

/** Splits the head lines ("제목: …") off an AI reply so the form can fill each box. */
export function splitPromptReply(text: string) {
  const fields: Record<string, string> = {}, rest: string[] = [];
  const names: Record<string, string> = {'제목': 'title', '한 줄 설명': 'oneLiner', '검색 설명': 'description', '핵심 요약': 'summary', '검색어': 'keywords'};
  let inBody = false;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = !inBody && /^(제목|한 줄 설명|검색 설명|핵심 요약|검색어)\s*[:：]\s*(.*)$/.exec(line.trim());
    if (m) {fields[names[m[1]]] = m[2].trim(); continue;}
    if (/^#{2,3}\s/.test(line.trim())) inBody = true;
    if (inBody || line.trim()) rest.push(line);
  }
  return {fields, body: rest.join('\n').trim()};
}
