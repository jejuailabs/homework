import AccessGate from '@/components/access-gate';
import CurriculumWorkspace from '@/modules/curriculum/workspace';
/** 업무 공간 메뉴의 한 칸. 업무 공간 관문(관리자 + 허용 계정)과 featureAccess/curriculum을 함께 지나야 열리고, 밖이면 잠금 안내만 보인다. */
export default function CurriculumPage() {return <AccessGate role="teacher"><CurriculumWorkspace/></AccessGate>;}
