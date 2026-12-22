import type { Metadata } from 'next';
import AccessGate from '@/components/access-gate';
import ClassArtbookWizard from '@/modules/class-artbook/wizard';
import ClassBookEntry from '@/modules/class-book/entry';

export const metadata: Metadata = {title: '우리 반 작품집', robots: {index: false, follow: false}};
export default function ClassArtbookPage() {return <AccessGate role="teacher"><ClassBookEntry/><ClassArtbookWizard/></AccessGate>;}
