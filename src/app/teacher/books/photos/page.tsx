import type {Metadata} from 'next';
import AccessGate from '@/components/access-gate';
import PhotoTidyScreen from '@/modules/photo-tidy/screen';

export const metadata: Metadata = {title: '사진 다듬기', robots: {index: false, follow: false}};
export default async function PhotoTidyPage({searchParams}: {searchParams: Promise<{class?: string | string[]}>}) {
  const {class: start} = await searchParams;
  return <AccessGate role="teacher"><PhotoTidyScreen start={typeof start === 'string' ? start : ''}/></AccessGate>;
}
