import AccessGate from '@/components/access-gate';
import PaperStudent from '@/modules/rolling-paper/student';

export default function StudentRollingPaperPage() {return <AccessGate role="student"><PaperStudent/></AccessGate>;}
