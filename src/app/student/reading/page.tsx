import {Suspense} from 'react';
import AccessGate from '@/components/access-gate';
import ReadingShelf from '@/modules/reading-log/shelf';
export default function ReadingPage(){return <AccessGate role="student"><Suspense><ReadingShelf/></Suspense></AccessGate>;}
