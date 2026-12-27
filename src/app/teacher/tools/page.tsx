import type {Metadata} from 'next';
import AccessGate from '@/components/access-gate';
import ToolBoard from '@/modules/tool-board/board';

export const metadata: Metadata = {title: '베리 보드'};
/** Tools opens straight into the Berry Board; the plain list of every tool lives at /teacher/tools/all. */
export default function ToolsPage() {
  return <AccessGate role="teacher"><ToolBoard/></AccessGate>;
}
