import {LINK_PREVIEW} from '@/lib/berry-brand';
import type {Metadata} from 'next';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import JsonLd from '@/modules/public-site/json-ld';
import {PUBLIC_SITE_INDEXABLE, SITE_NAME, SITE_URL} from '@/modules/public-site/site';
import {BlogBar, BlogStart, MaterialCard, PostCard} from '@/modules/blog/blog-article';
import {postUrl} from '@/modules/blog/posts';
import {allPosts, popularMaterials} from '@/modules/blog/store';
import {BLOG_NAME, SECTIONS, sectionById} from '@/modules/blog/taxonomy';

export const revalidate = 600;
export const dynamicParams = false;

export function generateStaticParams() {
  return SECTIONS.map(s => ({section: s.id}));
}

type Params = Promise<{section: string}>;

export async function generateMetadata({params}: {params: Params}): Promise<Metadata> {
  const s = sectionById((await params).section);
  if (!s) return {};
  const title = `${s.title} · ${SITE_NAME}`;
  // An empty 자료실 stays out of search until the first material is up.
  const empty = s.id === 'materials' && !(await allPosts()).some(p => p.material);
  return {
    title,
    description: s.blurb,
    alternates: {canonical: `/blog/${s.id}`},
    openGraph: {title, description: s.blurb, url: `${SITE_URL}/blog/${s.id}`, siteName: SITE_NAME, locale: 'ko_KR', type: 'website', images: [LINK_PREVIEW]},
    robots: {index: PUBLIC_SITE_INDEXABLE && !empty, follow: PUBLIC_SITE_INDEXABLE},
  };
}

export default async function BlogSectionPage({params}: {params: Params}) {
  const s = sectionById((await params).section);
  if (!s) notFound();
  const all = await allPosts(), posts = all.filter(p => p.section === s.id), materials = s.id === 'materials';
  const hasMaterials = all.some(p => p.material);
  const groups = s.categories.map(c => ({...c, items: posts.filter(p => p.category === c.id)})).filter(c => c.items.length);
  return (
    <div className="ps bl">
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'CollectionPage', name: s.title, description: s.blurb, url: `${SITE_URL}/blog/${s.id}`, inLanguage: 'ko-KR',
        isPartOf: {'@type': 'Blog', name: BLOG_NAME, url: `${SITE_URL}/blog`},
        hasPart: posts.map(p => ({'@type': materials ? 'LearningResource' : s.id === 'manual' ? 'TechArticle' : 'BlogPosting', [materials ? 'name' : 'headline']: p.title, url: postUrl(p)})),
      }}/>
      <BlogBar/>
      <div className="ps-wrap">
        <header className="ps-guide-hero">
          <nav className="ps-crumbs" aria-label="경로"><Link href="/">{SITE_NAME}</Link><span>›</span><Link href="/blog">블로그</Link><span>›</span><span>{s.name}</span></nav>
          <h1>{s.title}</h1>
          <p className="ps-lead">{s.blurb}</p>
        </header>
        <nav className="bl-tabs" aria-label="블로그 분류">
          <Link href="/blog">전체</Link>
          {SECTIONS.filter(x => x.id !== 'materials' || hasMaterials).map(x => <Link key={x.id} className={x.id === s.id ? 'active' : undefined} aria-current={x.id === s.id ? 'page' : undefined} href={`/blog/${x.id}`}>{x.name}</Link>)}
        </nav>
        <nav className="ps-catnav" aria-label={`${s.name} 분류`}>{groups.map(c => <a key={c.id} href={`#${c.id}`}>{c.name} <small>{c.items.length}</small></a>)}</nav>
        {materials && posts.length === 0 && <p className="admin-empty">자료를 준비하고 있어요. 곧 바로 쓰는 자료가 올라옵니다.</p>}
        {materials && posts.length > 3 && (
          <section className="ps-catblock" aria-labelledby="h-popular">
            <h2 id="h-popular">많이 받은 자료</h2>
            <div className="bl-mgrid">{popularMaterials(posts, 4).map((p, i) => <MaterialCard key={p.slug} post={p} priority={i < 2}/>)}</div>
          </section>
        )}
        {groups.map(c => (
          <section key={c.id} id={c.id} className="ps-catblock" aria-labelledby={`h-${c.id}`}>
            <h2 id={`h-${c.id}`}>{c.name}</h2><p>{c.blurb}</p>
            {materials
              ? <div className="bl-mgrid">{c.items.map(p => <MaterialCard key={p.slug} post={p}/>)}</div>
              : <div className="ps-cardgrid">{c.items.map(p => <PostCard key={p.slug} post={p}/>)}</div>}
          </section>
        ))}
        <BlogStart/>
      </div>
    </div>
  );
}
