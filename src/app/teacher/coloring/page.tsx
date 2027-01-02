import {Suspense} from 'react';
import {LoaderCircle} from 'lucide-react';
import AccessGate from '@/components/access-gate';
import ColoringTeacher from '@/modules/coloring/teacher';

export default function TeacherColoringPage() {
  return <AccessGate role="teacher"><Suspense fallback={<div className="center-state" role="status" aria-busy="true"><LoaderCircle className="spin"/></div>}><ColoringTeacher/></Suspense></AccessGate>;
}
