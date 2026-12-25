import {Suspense} from 'react';
import {LoaderCircle} from 'lucide-react';
import AccessGate from '@/components/access-gate';
import PaperTeacher from '@/modules/rolling-paper/teacher';

export default function TeacherRollingPaperPage() {
  return <AccessGate role="teacher"><Suspense fallback={<div className="center-state" role="status" aria-busy="true"><LoaderCircle className="spin"/></div>}><PaperTeacher/></Suspense></AccessGate>;
}
