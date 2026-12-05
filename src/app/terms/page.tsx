import type {Metadata} from 'next';
import Terms from '@/modules/legal/terms';

export const metadata: Metadata = {
  title: '이용약관 · 모두의 교실',
  description: '모두의 교실 이용 조건과 이용자의 권리·의무를 안내합니다.',
};
export default function TermsPage() {
  return <Terms/>;
}
