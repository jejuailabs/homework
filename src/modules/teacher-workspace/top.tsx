'use client';
import {useEffect, useState} from 'react';
import {BriefcaseBusiness, Download} from 'lucide-react';
import ToBerry from '@/modules/berry-panel/to-berry';
import {call} from './api';
import {ExportMenu} from './export-menu';
import WorkspaceNav, {type WorkspaceSection, type WorkspaceTab} from './nav';
import './styles.css';

let workspaceKnown: boolean | undefined;
/** Whether the workspace store is on. Remembered for the visit so moving between menus does not flicker. */
export function useWorkspaceAvailable() {
  const [available, setAvailable] = useState<boolean | null>(workspaceKnown ?? null);
  useEffect(() => {
    if (workspaceKnown !== undefined) return;
    call<{available: boolean}>('status').then(data => {workspaceKnown = !!data.available; setAvailable(workspaceKnown);}).catch(() => setAvailable(false));
  }, []);
  return available;
}

/**
 * The same top for every menu under 업무 공간: title, Berry and export buttons, then the menu tabs.
 * Every page below it uses the full page width, so the tabs never jump when moving between menus.
 */
export default function WorkspaceTop({current, onPick, nav = true}: {current: WorkspaceSection; onPick?: (tab: WorkspaceTab) => void; nav?: boolean}) {
  const available = useWorkspaceAvailable(), [exporting, setExporting] = useState(false);
  return <div className="wsp-shell wsp-top">
    <div className="wsp-heading"><div><h2><BriefcaseBusiness size={24}/> 업무 공간</h2><p>일정·할 일·시간표·수업 일지·업무 폴더와 교무수첩을 한곳에서 봐요. 베리가 넣은 항목은 선생님이 확정해야 반영돼요.</p></div>
      <div className="wsp-actions"><ToBerry topic="업무에 어떤 걸 도와드릴까요? 일정·할 일·수업 일지·학생 기록을 말로 시켜 주세요."/>{available && <button type="button" className="button soft" onClick={() => setExporting(true)}><Download size={15}/>내보내기</button>}</div></div>
    {nav && <WorkspaceNav current={current} onPick={onPick}/>}
    {exporting && <ExportMenu onClose={() => setExporting(false)}/>}
  </div>;
}

/** Title of one menu, shown under the tabs. */
export function WorkspaceSubhead({title, children, actions}: {title: string; children?: React.ReactNode; actions?: React.ReactNode}) {
  return <header className="wsp-subhead"><div><h3>{title}</h3>{children && <p>{children}</p>}</div>{actions && <div className="wsp-actions">{actions}</div>}</header>;
}
