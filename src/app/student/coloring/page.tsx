import {Suspense} from 'react';
import {LoaderCircle} from 'lucide-react';
import AccessGate from '@/components/access-gate';
import ColoringStudent from '@/modules/coloring/student';

export default function StudentColoringPage() {
  return <AccessGate role="student"><Suspense fallback={<div className="center-state" role="status" aria-busy="true"><LoaderCircle className="spin"/></div>}><ColoringStudent/></Suspense></AccessGate>;
}
