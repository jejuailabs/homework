import {notFound} from 'next/navigation';
import PyeongeoStudio from '@/modules/pyeongeo-studio/studio';
/** 로그인 없이 화면과 실제 초안을 확인하는 로컬 전용 시험 페이지. 개발 서버(next dev)가 아니면 없는 주소다. */
export default function PyeongeoPreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <main className="pys-page"><PyeongeoStudio endpoint="/api/pyeongeo-preview" uploads={false}/></main>;
}
