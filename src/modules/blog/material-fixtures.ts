import type {MaterialFiles} from './materials';
import type {BlogPost} from './posts';

// Local QA only: with BLOG_MATERIALS_FIXTURE=1 in development, the blog shows these sample
// 자료실 posts instead of Firestore, so the cards, article and download box can be checked
// without signing in or touching live data. Never active in production builds.
export const fixtureEnabled = () => process.env.NODE_ENV !== 'production' && process.env.BLOG_MATERIALS_FIXTURE === '1';

/** Sample images that already ship in /public, used as thumbnails in fixture mode. */
export const FIXTURE_IMAGES = ['/characters/cat-mochi.webp', '/characters/rabbit-tori.webp', '/characters/otter-moa.webp', '/characters/dog-dubu.webp', '/characters/hamster-kong.webp'];

const key = (id: string, name: string) => `blog-materials/fixture${id}/${name}`;
const para = (topic: string) => `${topic} 자료는 학기 초마다 새로 만들기 번거로운 부분을 덜어 드리려고 준비했습니다. 아이들이 직접 쓰고 이야기 나누는 칸을 넉넉하게 두어 수업 한 차시 안에 끝낼 수 있습니다. 출력해서 바로 나눠 주거나 화면에 띄워 함께 채워도 됩니다.`;

function sample(slug: string, category: string, title: string, oneLiner: string, format: 'PDF' | 'HWPX' | 'PPTX', pages: number, downloads: number, previews: number): {post: BlogPost; files: MaterialFiles} {
  return {
    post: {
      slug, section: 'materials', category, title,
      description: `${title}. ${oneLiner} 쓰는 방법과 함께 쓰면 좋은 모두의 교실 도구까지 정리했습니다. Google 로그인 후 바로 내려받으세요.`,
      keywords: [title.split(' ').slice(0, 2).join(' '), '초등 자료', '무료 다운로드', '모두의 교실'],
      summary: `${title}는 ${oneLiner.replace(/\.$/, '')} 자료로, 로그인 후 바로 내려받아 수업에 쓸 수 있습니다.`,
      audience: ['teacher'], minutes: 4, published: '2026-12-06', updated: '2026-12-06',
      hero: {mock: 'board', alt: title},
      sections: [
        {heading: '이런 고민 있으시죠?', body: [para(title), para('이번')]},
        {heading: '자료 구성', body: [`모두 ${pages}쪽으로 구성했습니다.`], steps: ['표지와 활동 안내', '개인 활동지', '모둠 정리지', '교실 게시용 한 장']},
        {heading: '수업에서 쓰는 방법', body: [para('수업')], steps: ['활동지를 나눠 줍니다.', '개인 칸을 먼저 채웁니다.', '모둠별로 모아 발표합니다.'], tip: '참여보드에 사진으로 올리면 반 전체가 함께 봅니다.'},
        {heading: '함께 쓰면 좋은 활동', body: [para('함께')]},
      ],
      faq: [
        {q: '몇 학년에 맞나요?', a: '3~6학년에 맞게 만들었습니다. 저학년은 그림 칸 위주로 쓰면 좋습니다.'},
        {q: '수정해서 써도 되나요?', a: '네. 우리 반에 맞게 고쳐 쓰셔도 됩니다. 다시 배포할 때는 출처를 남겨 주세요.'},
        {q: '왜 로그인이 필요한가요?', a: '선생님 전용 자료라서 Google 계정으로 로그인한 선생님께만 드립니다. 별도 가입 양식은 없습니다.'},
      ],
      related: [], features: category === 'class-mgmt' ? ['points', 'board'] : ['board', 'homework'],
      material: {oneLiner, format, fileName: `${title}.${format.toLowerCase()}`, size: 340_000 + pages * 51_000, pages, grades: ['3학년', '4학년', '5학년', '6학년'], subjects: ['창체'], thumb: true, previews, downloads},
      source: 'db',
    },
    files: {fileKey: key(slug.slice(0, 8), 'file'), thumbKey: key(slug.slice(0, 8), 'thumb'), previewKeys: Array.from({length: previews}, (_, i) => key(slug.slice(0, 8), `p${i}`))},
  };
}

export const MATERIAL_FIXTURES = [
  sample('class-rules-worksheet', 'class-mgmt', '학급 규칙 만들기 활동지', '아이들이 직접 정하는 학기 초 규칙 4쪽 활동지.', 'PDF', 4, 128, 3),
  sample('reading-log-template', 'lesson', '독서 기록장 양식', '한 권 읽을 때마다 한 장, 생각을 넓히는 질문 칸.', 'HWPX', 6, 54, 2),
  sample('parent-letter-template', 'admin-forms', '가정통신문 기본 서식', '학년 초 안내·행사 알림에 바로 쓰는 서식 묶음.', 'HWPX', 3, 9, 1),
  sample('semester-end-awards', 'seasonal', '학기말 칭찬 상장 모음', '반 아이 모두에게 줄 수 있는 30가지 칭찬 상장.', 'PPTX', 30, 201, 4),
];
