import type {Metadata} from 'next';
import AccessGate from '@/components/access-gate';
import ToolsHub from '@/components/tools-hub';
import BerryBoardEntry from '@/modules/tool-board/entry';
import ClassScreenEntry from '@/modules/class-screen/entry';
import PyeongeoStudioEntry from '@/modules/pyeongeo-studio/entry';

export const metadata: Metadata = {title: '도구 전체 목록'};
/** Every tool as a list, with favourites and hiding. Reached from the Berry Board menu. */
export default function AllToolsPage() {
  return <AccessGate role="teacher"><BerryBoardEntry/><ClassScreenEntry/><PyeongeoStudioEntry/><ToolsHub/></AccessGate>;
}
