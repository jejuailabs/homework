import AccessGate from '@/components/access-gate';
import NoticeStudent from '@/modules/class-notice/student';

export default function StudentNoticesPage() {return <AccessGate role="student"><NoticeStudent/></AccessGate>;}
