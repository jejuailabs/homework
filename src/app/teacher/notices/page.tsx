import {Suspense} from 'react';
import {LoaderCircle} from 'lucide-react';
import AccessGate from '@/components/access-gate';
import NoticeTeacher from '@/modules/class-notice/teacher';

export default function TeacherNoticesPage() {
  return <AccessGate role="teacher"><Suspense fallback={<div className="center-state" role="status" aria-busy="true"><LoaderCircle className="spin"/></div>}><NoticeTeacher/></Suspense></AccessGate>;
}
