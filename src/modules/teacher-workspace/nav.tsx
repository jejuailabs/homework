'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {BookUser, CalendarDays, ClipboardCheck, ClipboardList, FileStack, FolderTree, GraduationCap, LayoutDashboard, Lock, NotebookPen, Paperclip, Table} from 'lucide-react';
import './styles.css';

/** Sections inside the workspace page. They switch in place and are addressed by #hash from other pages. */
export const WORKSPACE_TABS = [
  {id: 'home', label: '홈', icon: LayoutDashboard},
  {id: 'calendar', label: '일정', icon: CalendarDays},
  {id: 'timetable', label: '시간표', icon: Table},
  {id: 'day', label: '교실 하루', icon: ClipboardCheck},
  {id: 'lessons', label: '수업 일지', icon: NotebookPen},
  {id: 'folders', label: '업무 폴더', icon: FolderTree},
] as const;
export type WorkspaceTab = typeof WORKSPACE_TABS[number]['id'];
export type WorkspaceSection = WorkspaceTab | 'notebook' | 'records' | 'documents' | 'files' | 'curriculum';
const HOME = '/teacher/me/workspace';

let notebookKnown: boolean | undefined, curriculumKnown: boolean | undefined;
/**
 * One menu for everything under 업무 공간. The notebook and per-student records are pages of their own
 * (the notebook keeps its password lock), so they are links; the rest switch inside the workspace page.
 */
export default function WorkspaceNav({current, onPick}: {current: WorkspaceSection; onPick?: (tab: WorkspaceTab) => void}) {
  const [notebook, setNotebook] = useState(notebookKnown ?? current === 'notebook');
  useEffect(() => {
    if (notebookKnown !== undefined) return;
    fetch('/api/teacher-notebook/status', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(data => {notebookKnown = !!data?.available; setNotebook(notebookKnown);}).catch(() => {});
  }, []);
  // 교육과정(수업시수·진도표)은 업무 공간 아래 메뉴: 같은 관문을 지난 계정에만 보인다.
  const [curriculum, setCurriculum] = useState(curriculumKnown ?? false);
  useEffect(() => {
    if (curriculumKnown !== undefined) return;
    fetch('/api/curriculum/status', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(data => {curriculumKnown = !!data?.available; setCurriculum(curriculumKnown);}).catch(() => {});
  }, []);
  return <nav className="wsp-tabs" aria-label="업무 공간 메뉴">
    {WORKSPACE_TABS.map(({id, label, icon: Icon}) => onPick
      ? <button key={id} type="button" aria-current={current === id ? 'page' : undefined} className={current === id ? 'is-active' : ''} onClick={() => onPick(id)}><Icon size={16}/>{label}</button>
      : <Link key={id} href={id === 'home' ? HOME : `${HOME}#${id}`}><Icon size={16}/>{label}</Link>)}
    {curriculum && <Link href="/teacher/curriculum" aria-current={current === 'curriculum' ? 'page' : undefined} className={current === 'curriculum' ? 'is-active' : ''}><GraduationCap size={16}/>교육과정</Link>}
    {notebook && <Link href="/teacher/me/notebook" aria-current={current === 'notebook' ? 'page' : undefined} className={current === 'notebook' ? 'is-active' : ''}><BookUser size={16}/>교무수첩<Lock size={12} aria-label="비밀번호로 잠김"/></Link>}
    <Link href="/teacher/me/records" aria-current={current === 'records' ? 'page' : undefined} className={current === 'records' ? 'is-active' : ''}><ClipboardList size={16}/>학생별 기록</Link>
    <Link href="/teacher/me/documents" aria-current={current === 'documents' ? 'page' : undefined} className={current === 'documents' ? 'is-active' : ''}><FileStack size={16}/>공문처리</Link>
    <Link href="/teacher/me/files" aria-current={current === 'files' ? 'page' : undefined} className={current === 'files' ? 'is-active' : ''}><Paperclip size={16}/>자료함</Link>
  </nav>;
}
