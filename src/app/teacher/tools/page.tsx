import AccessGate from '@/components/access-gate';
import ToolsHub from '@/components/tools-hub';
import ClassScreenEntry from '@/modules/class-screen/entry';
import PyeongeoStudioEntry from '@/modules/pyeongeo-studio/entry';

export default function ToolsPage() {
  return <AccessGate role="teacher"><ClassScreenEntry/><PyeongeoStudioEntry/><ToolsHub/></AccessGate>;
}
