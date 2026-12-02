import type {Metadata} from 'next';
import PublicReadingShelf from '@/modules/reading-log/public';
export const metadata: Metadata = {title: '우리 반 독서 책장', robots: {index: false, follow: false}, referrer: 'no-referrer'};
export default async function Page({params}: {params: Promise<{token: string}>}) {return <PublicReadingShelf token={(await params).token}/>;}
