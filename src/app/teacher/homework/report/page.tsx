import {Suspense} from 'react';
import AccessGate from '@/components/access-gate';
import HomeworkReportTeacher from '@/components/homework-report-teacher';

export default function TeacherHomeworkReportPage() {return <AccessGate role="teacher"><Suspense><HomeworkReportTeacher/></Suspense></AccessGate>;}
