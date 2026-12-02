import AccessGate from '@/components/access-gate';
import ReadingTeacher from '@/modules/reading-log/teacher';
export default function TeacherReadingPage(){return <AccessGate role="teacher"><ReadingTeacher/></AccessGate>;}
