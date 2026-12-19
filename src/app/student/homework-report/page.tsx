import AccessGate from '@/components/access-gate';
import HomeworkReportStudent from '@/components/homework-report-student';

export default function StudentHomeworkReportPage() {return <AccessGate role="student"><HomeworkReportStudent/></AccessGate>;}
