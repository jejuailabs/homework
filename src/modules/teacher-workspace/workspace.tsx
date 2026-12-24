'use client';
import {useEffect, useState} from 'react';
import {LoaderCircle} from 'lucide-react';
import {CalendarTab} from './calendar';
import {FoldersTab} from './folders';
import {HomeTab} from './home';
import {WORKSPACE_TABS, type WorkspaceTab} from './nav';
import WorkspaceTop, {useWorkspaceAvailable} from './top';
import {LessonsTab} from './lessons';
import {TimetableTab} from './timetable';
import {ClassDayTab} from '@/modules/class-day/day';
import './styles.css';

type Tab = WorkspaceTab;
export default function TeacherWorkspace() {
  const [tab, setTab] = useState<Tab>('home'), available = useWorkspaceAvailable();
  useEffect(() => {
    const read = () => {const hash = window.location.hash.slice(1); setTab(WORKSPACE_TABS.some(t => t.id === hash) ? hash as Tab : 'home');};
    read(); window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const choose = (id: Tab) => {setTab(id); history.replaceState(null, '', id === 'home' ? window.location.pathname : `#${id}`); window.scrollTo({top: 0});};
  return <section className="wsp-page wsp-shell">
    <WorkspaceTop current={tab} onPick={choose} nav={available !== false}/>
    {available === null ? <p className="wsp-muted"><LoaderCircle className="spin" size={16}/> 확인 중…</p> : !available ? <div className="wsp-card"><h3>지금은 쓸 수 없어요</h3><p className="wsp-muted">업무 공간이 잠시 멈춰 있어요. 저장한 기록은 그대로 있어요.</p></div> : <>
      {tab === 'home' && <HomeTab onPick={choose}/>}
      {tab === 'calendar' && <CalendarTab/>}
      {tab === 'timetable' && <TimetableTab onLessons={() => choose('lessons')}/>}
      {tab === 'day' && <ClassDayTab/>}
      {tab === 'lessons' && <LessonsTab/>}
      {tab === 'folders' && <FoldersTab/>}
    </>}
  </section>;
}
