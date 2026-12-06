import 'server-only';
import {cache} from 'react';
import {db} from '@/lib/server/admin';
import {parseMaterial, type MaterialFiles} from './materials';
import {MATERIAL_FIXTURES, fixtureEnabled} from './material-fixtures';
import {STATIC_POSTS, sortPosts, type BlogPost} from './posts';
import {FEATURES, categoryOf, isBlogSection} from './taxonomy';
import type {MockId} from '@/modules/public-site/types';

const MOCKS = new Set<string>(['dashboard', ...Object.values(FEATURES).map(f => f.mock)]);

// Published posts written from the admin menu live in Firestore `blogPosts`.
// Pages read them at render time (ISR), so a publish needs no code deploy.
export const BLOG_COLLECTION = 'blogPosts';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const str = (v: unknown, max = 20000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const strList = (v: unknown) => Array.isArray(v) && v.every(x => str(x));

/** Keeps a malformed document from breaking a public page: anything off-shape is skipped. */
export function toPost(id: string, d: Record<string, unknown>): BlogPost | null {
  const section = d.section, category = d.category;
  if (d.status !== 'published' || typeof section !== 'string' || !isBlogSection(section) || typeof category !== 'string' || !categoryOf(section, category)) return null;
  if (!SLUG.test(String(d.slug ?? id)) || !str(d.title, 120) || !str(d.description, 300) || !str(d.summary, 600)) return null;
  const sections = Array.isArray(d.sections) ? d.sections.filter(s => s && str((s as {heading?: unknown}).heading, 120) && strList((s as {body?: unknown}).body)) : [];
  if (!sections.length) return null;
  // A 자료실 post without a valid file is skipped: its whole point is the download.
  const material = section === 'materials' ? parseMaterial(d.material) : null;
  if (section === 'materials' && !material) return null;
  const hero = d.hero as {src?: unknown; mock?: unknown; alt?: unknown} | undefined;
  return {
    slug: String(d.slug ?? id),
    section,
    category,
    title: String(d.title),
    seoTitle: str(d.seoTitle, 80) ? String(d.seoTitle) : undefined,
    description: String(d.description),
    keywords: strList(d.keywords) ? (d.keywords as string[]).slice(0, 12) : [],
    summary: String(d.summary),
    audience: ['teacher'],
    minutes: typeof d.minutes === 'number' ? d.minutes : 5,
    published: str(d.published, 10) ? String(d.published) : String(d.updated ?? '2026-11-18'),
    updated: str(d.updated, 10) ? String(d.updated) : String(d.published ?? '2026-11-18'),
    hero: hero && str(hero.src, 1000) && String(hero.src).startsWith('https://') && str(hero.alt, 300)
      ? {src: String(hero.src), alt: String(hero.alt)}
      : {mock: (typeof hero?.mock === 'string' && MOCKS.has(hero.mock) ? hero.mock : 'dashboard') as MockId, alt: str(hero?.alt, 300) ? String(hero!.alt) : String(d.title)},
    sections: sections as BlogPost['sections'],
    faq: Array.isArray(d.faq) ? (d.faq as {q?: unknown; a?: unknown}[]).filter(f => str(f.q, 300) && str(f.a, 1500)) as BlogPost['faq'] : [],
    related: strList(d.related) ? (d.related as string[]) : [],
    features: strList(d.features) ? (d.features as BlogPost['features']) : undefined,
    ...(material ? {material: material.info} : {}),
    source: 'db',
  };
}

async function loadDbPosts(): Promise<BlogPost[]> {
  if (fixtureEnabled()) return MATERIAL_FIXTURES.map(f => f.post);
  try {
    const snap = await db().collection(BLOG_COLLECTION).where('status', '==', 'published').get();
    const taken = new Set(STATIC_POSTS.map(p => p.slug));
    return snap.docs.map(doc => toPost(doc.id, doc.data())).filter((p): p is BlogPost => !!p && !taken.has(p.slug));
  } catch (error) {
    // A Firestore outage (or a build without credentials) still serves the hand-written guides.
    console.error('[blog] published posts unavailable', error instanceof Error ? error.message : error);
    return [];
  }
}

/** Every public post, newest first. Cached per request. */
export const allPosts = cache(async () => sortPosts([...STATIC_POSTS, ...await loadDbPosts()]));

export async function postBySlug(slug: string) {
  return (await allPosts()).find(p => p.slug === slug);
}

/** R2 keys of a published 자료실 post, for the download and thumbnail routes only (never sent to pages). */
export async function materialFiles(slug: string): Promise<MaterialFiles | null> {
  if (fixtureEnabled()) return MATERIAL_FIXTURES.find(f => f.post.slug === slug)?.files ?? null;
  const snap = await db().collection(BLOG_COLLECTION).doc(slug).get();
  const d = snap.data();
  if (!d || d.status !== 'published' || d.section !== 'materials') return null;
  return parseMaterial(d.material)?.files ?? null;
}

/** 자료실 posts first by downloads, then newest: "인기 자료". */
export function popularMaterials(posts: BlogPost[], limit = 6) {
  return posts.filter(p => p.material).sort((a, b) => (b.material!.downloads - a.material!.downloads) || b.published.localeCompare(a.published)).slice(0, limit);
}
