import type {Metadata} from 'next';
import AccountDeletePage from '@/modules/berry-account/delete-page';

export const metadata: Metadata = {
  title: '계정·데이터 삭제 | 모두의 교실 · 베리',
  description: '베리 앱과 모두의 교실 선생님 계정, 베리 대화 기록을 지우는 방법과 처리 기간을 안내합니다.',
  alternates: {canonical: 'https://ourclass.co.kr/account/delete'},
};
export default function Page() {return <AccountDeletePage/>;}
