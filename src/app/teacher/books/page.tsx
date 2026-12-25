import type {Metadata} from 'next';
import AccessGate from '@/components/access-gate';
import ClassBookScreen from '@/modules/class-book/screen';

export const metadata: Metadata = {title: '문집 만들기', robots: {index: false, follow: false}};
export default function ClassBookPage() {return <AccessGate role="teacher"><ClassBookScreen/></AccessGate>;}
