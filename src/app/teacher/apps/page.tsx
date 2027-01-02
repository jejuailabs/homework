import type {Metadata} from 'next';
import AccessGate from '@/components/access-gate';
import ClassApps from '@/modules/class-apps/showcase';

export const metadata: Metadata = {title: '교실 앱'};
export default function ClassAppsPage() {
  return <AccessGate role="teacher"><ClassApps/></AccessGate>;
}
