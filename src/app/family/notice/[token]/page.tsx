import type {Metadata} from 'next';
import NoticeFamily from '@/modules/class-notice/family';
export const metadata: Metadata = {title: '우리 반 알림장', robots: {index: false, follow: false, nocache: true}, referrer: 'no-referrer'};
export default async function Page({params}: {params: Promise<{token: string}>}) {return <NoticeFamily token={(await params).token}/>;}
