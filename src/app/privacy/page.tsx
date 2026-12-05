import type {Metadata} from 'next';
import PrivacyPolicy from '@/modules/legal/privacy';

export const metadata: Metadata = {
  title: '개인정보처리방침 · 모두의 교실',
  description: '모두의 교실이 처리하는 개인정보, 보유 기간, 위탁과 국외 이전, 이용자의 권리를 안내합니다.',
};
export default function PrivacyPage() {
  return <PrivacyPolicy/>;
}
