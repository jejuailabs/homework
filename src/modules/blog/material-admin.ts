import 'server-only';
import {revalidatePath} from 'next/cache';
import {db} from '@/lib/server/admin';
import {ApiError} from '@/lib/server/policy';
import {r2FilesBucket, r2Head, r2UploadUrl} from '@/lib/server/r2';
import {MATERIAL_FILE_BYTES, MATERIAL_IMAGE_BYTES, MATERIAL_PREVIEWS, checkMaterialDraft, formatOf, parseMaterialBody, readingMinutes, safeFileName} from './materials';
import {BLOG_COLLECTION, allPosts} from './store';
import {FEATURES, categoryOf} from './taxonomy';

// Admin "자료 올리기": the browser puts each file straight into R2 with a signed address, then
// one save call checks the files really landed and publishes the 자료실 post.

const DRAFT = /^[A-Za-z0-9_-]{12,40}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_TYPES: Record<string, string> = {'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg'};
const seoulDay = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown, max: number) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,，\n]/) : []).map(x => String(x).trim()).filter(Boolean).slice(0, max);

export type UploadRole = 'file' | 'thumb' | `p${1 | 2 | 3 | 4}`;

/** A signed PUT address for one file of a draft. Role names the slot so a draft folder holds file, thumb, p1..p4. */
export async function materialUploadUrl(input: Record<string, unknown>) {
  const bucket = r2FilesBucket();
  if (!bucket) throw new ApiError(503, '파일 보관소(R2) 설정이 없어요.', 'R2_NOT_CONFIGURED');
  const draft = text(input.draft, 40), role = text(input.role, 8), name = text(input.name, 160), type = text(input.type, 100), size = Number(input.size);
  if (!DRAFT.test(draft)) throw new ApiError(400, '다시 시도해 주세요.', 'BAD_DRAFT');
  if (!Number.isSafeInteger(size) || size <= 0) throw new ApiError(400, '빈 파일은 올릴 수 없어요.', 'EMPTY_FILE');
  let key: string, contentType: string;
  if (role === 'file') {
    const format = formatOf(name);
    if (!format) throw new ApiError(400, 'PDF·HWPX·HWP·PPTX·DOCX·XLSX·ZIP·PNG·JPG 파일만 올릴 수 있어요.', 'BAD_FORMAT');
    if (size > MATERIAL_FILE_BYTES) throw new ApiError(400, '자료 파일은 200MB까지 올릴 수 있어요.', 'TOO_LARGE');
    key = `blog-materials/${draft}/file.${format.toLowerCase()}`;
    contentType = type || 'application/octet-stream';
  } else if (role === 'thumb' || /^p[1-4]$/.test(role)) {
    const ext = IMAGE_TYPES[type];
    if (!ext) throw new ApiError(400, '이미지는 WEBP·PNG·JPG만 올릴 수 있어요.', 'BAD_IMAGE');
    if (size > MATERIAL_IMAGE_BYTES) throw new ApiError(400, '이미지는 8MB까지 올릴 수 있어요.', 'TOO_LARGE');
    key = `blog-materials/${draft}/${role}.${ext}`;
    contentType = type;
  } else throw new ApiError(400, '다시 시도해 주세요.', 'BAD_ROLE');
  return {key, contentType, uploadUrl: await r2UploadUrl(key, {size, contentType, seconds: 15 * 60, bucket})};
}

async function landed(key: string, bucket: string) {
  const head = await r2Head(key, bucket);
  if (!head || head.size <= 0) throw new ApiError(400, '올린 파일을 찾지 못했어요. 파일을 다시 골라 주세요.', 'UPLOAD_MISSING');
  return head;
}

/** Validates the form, checks every file is in R2, and publishes the post. */
export async function publishMaterial(uid: string, input: Record<string, unknown>) {
  const bucket = r2FilesBucket();
  if (!bucket) throw new ApiError(503, '파일 보관소(R2) 설정이 없어요.', 'R2_NOT_CONFIGURED');
  const draft = text(input.draft, 40), slug = text(input.slug, 80).toLowerCase(), category = text(input.category, 40);
  if (!DRAFT.test(draft)) throw new ApiError(400, '다시 시도해 주세요.', 'BAD_DRAFT');
  if (!SLUG.test(slug)) throw new ApiError(400, '주소는 영어 소문자·숫자·하이픈(-)으로 써 주세요. 예: class-rules-worksheet', 'BAD_SLUG');
  if (!categoryOf('materials', category)) throw new ApiError(400, '분류를 골라 주세요.', 'BAD_CATEGORY');
  const title = text(input.title, 60), oneLiner = text(input.oneLiner, 120), description = text(input.description, 160), summary = text(input.summary, 300);
  const keywords = list(input.keywords, 10), grades = list(input.grades, 7), subjects = list(input.subjects, 6);
  const features = list(input.features, 3).filter(f => f in FEATURES);
  const body = parseMaterialBody(text(input.body, 20000));
  const problems = checkMaterialDraft({title, description, summary, keywords, body});
  if (oneLiner.length < 8) problems.push('한 줄 설명을 8자 이상 써 주세요.');
  if (problems.length) throw Object.assign(new ApiError(400, '검색 기준에 맞지 않는 칸이 있어요.', 'MATERIAL_CHECK'), {problems});
  if ((await allPosts()).some(p => p.slug === slug)) throw new ApiError(409, '이미 쓰는 주소예요. 다른 주소를 써 주세요.', 'SLUG_TAKEN');

  const fileKey = text(input.fileKey, 300), thumbKey = text(input.thumbKey, 300);
  const previewKeys = list(input.previewKeys, MATERIAL_PREVIEWS);
  const mine = (k: string) => k.startsWith(`blog-materials/${draft}/`);
  if (!fileKey || !mine(fileKey) || [thumbKey, ...previewKeys].some(k => k && !mine(k))) throw new ApiError(400, '자료 파일을 먼저 올려 주세요.', 'NO_FILE');
  const fileName = safeFileName(text(input.fileName, 160)), format = formatOf(fileName);
  if (!format) throw new ApiError(400, '자료 파일 형식을 확인해 주세요.', 'BAD_FORMAT');
  const [file] = await Promise.all([landed(fileKey, bucket), ...(thumbKey ? [landed(thumbKey, bucket)] : []), ...previewKeys.map(k => landed(k, bucket))]);
  const pages = Number(input.pages), day = seoulDay();

  await db().collection(BLOG_COLLECTION).doc(slug).create({
    status: 'published', slug, section: 'materials', category, title, description, summary, keywords,
    minutes: readingMinutes(body, summary),
    hero: {mock: FEATURES[(features[0] ?? 'board') as keyof typeof FEATURES].mock, alt: title},
    sections: body.sections, faq: body.faq, related: list(input.related, 6).filter(s => SLUG.test(s)), ...(features.length ? {features} : {}),
    material: {
      oneLiner, format, fileName, size: file.size, ...(Number.isInteger(pages) && pages > 0 && pages < 1000 ? {pages} : {}),
      grades, subjects, fileKey, ...(thumbKey ? {thumbKey} : {}), previewKeys, downloads: 0,
    },
    published: day, updated: day, createdAt: new Date().toISOString(), createdBy: uid,
  });
  for (const path of ['/blog', '/blog/materials', `/blog/materials/${slug}`, '/sitemap.xml', '/blog/rss.xml', '/llms.txt']) revalidatePath(path);
  return {slug, path: `/blog/materials/${slug}`};
}
