import type {Metadata} from 'next';
import AccessGate from '@/components/access-gate';
import ToolBoard from '@/modules/tool-board/board';

export const metadata: Metadata = {title: '베리 보드'};
export default function BerryBoardPage() {return <AccessGate role="teacher"><ToolBoard/></AccessGate>;}
