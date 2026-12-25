import {LINK_PREVIEW} from '@/lib/berry-brand';
import type {Metadata} from 'next';
import LoginScreen from '@/components/login-screen';
import JsonLd from '@/modules/public-site/json-ld';
import {FAQ, landingJsonLd} from '@/modules/public-site/landing-sections';
import GalleryHero from '@/modules/public-site/main-gallery/hero';
import GalleryRooms from '@/modules/public-site/main-gallery/rooms';
import '@/modules/public-site/main-gallery/main-gallery.css';
import {SITE_NAME, SITE_ONE_LINER, SITE_URL} from '@/modules/public-site/site';

// Home: the sign-in screen first (signed-in users go straight to their
// classroom), then the public introduction that search engines read.
const title = '모두의 교실 (교실닷컴 · 교실.com · ourclass) - 숙제·작품 전시·AI 비서 베리가 있는 우리 반 교실';

export const metadata: Metadata = {
  title,
  description: SITE_ONE_LINER,
  keywords: ['모두의 교실', '모두의교실', '교실닷컴', '교실.com', '교실 닷컴', 'ourclass', '아워클래스', '온라인 숙제', '학급 작품 전시', 'AI 교실', '교사용 AI 비서', '참여보드', '학급 운영'],
  alternates: {canonical: '/'},
  openGraph: {title, description: SITE_ONE_LINER, url: SITE_URL, siteName: SITE_NAME, locale: 'ko_KR', type: 'website', images: [LINK_PREVIEW]},
  robots: {index: true, follow: true},
};

// ?start=teacher (the tour's "바로 내 교실 써 보기") opens on the teacher tab, one Google button away from a classroom.
export default async function LoginPage({searchParams}: {searchParams: Promise<{start?: string | string[]}>}) {
  const {start} = await searchParams;
  return <div className="mg">
    <link rel="stylesheet" precedence="default" href="https://fonts.googleapis.com/css2?family=Gaegu:wght@700&family=Nanum+Pen+Script&display=swap"/>
    <JsonLd data={landingJsonLd()}/>
    <GalleryHero><LoginScreen ticket defaultTab={start === 'teacher' ? 'teacher' : 'student'}/></GalleryHero>
    <GalleryRooms FAQ={FAQ}/>
  </div>;
}
