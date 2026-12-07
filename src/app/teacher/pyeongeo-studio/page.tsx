import AccessGate from '@/components/access-gate';
import PyeongeoStudio from '@/modules/pyeongeo-studio/studio';
/** 시험 중인 평어생성기. 도구 페이지 입구는 관리자·허용 계정에만 보이고, 서버가 매 요청 다시 본다. */
export default function PyeongeoStudioPage() {return <AccessGate role="teacher"><main style={{maxWidth: 1240, margin: '0 auto', padding: '24px 16px 80px'}}><PyeongeoStudio endpoint="/api/pyeongeo-studio/generate"/></main></AccessGate>;}
