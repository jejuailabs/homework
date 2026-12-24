'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {CalendarDays, ClipboardCheck, FolderTree, GraduationCap, Lock, Sun} from 'lucide-react';
import {WORKSPACE_GROUPS, groupOf, isTab, sectionHref, type WorkspaceSection, type WorkspaceTab} from './menu';
import './styles.css';

export type {WorkspaceSection, WorkspaceTab};
const ICONS = {today: Sun, calendar: CalendarDays, class: GraduationCap, day: ClipboardCheck, drawer: FolderTree};

let notebookKnown: boolean | undefined, curriculumKnown: boolean | undefined;
/**
 * One menu for everything under 업무 공간: five groups, and under them the sections of the open group.
 * Sections of the workspace page switch in place; the others are pages of their own (the notebook keeps its password lock).
 */
export default function WorkspaceNav({current, onPick}: {current: WorkspaceSection; onPick?: (tab: WorkspaceTab) => void}) {
  const [notebook, setNotebook] = useState(notebookKnown ?? current === 'notebook');
  useEffect(() => {
    if (notebookKnown !== undefined) return;
    fetch('/api/teacher-notebook/status', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(data => {notebookKnown = !!data?.available; setNotebook(notebookKnown);}).catch(() => {});
  }, []);
  // 교육과정(수업시수·진도표)은 같은 관문을 지난 계정에만 보인다.
  const [curriculum, setCurriculum] = useState(curriculumKnown ?? current === 'curriculum');
  useEffect(() => {
    if (curriculumKnown !== undefined) return;
    fetch('/api/curriculum/status', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(data => {curriculumKnown = !!data?.available; setCurriculum(curriculumKnown);}).catch(() => {});
  }, []);
  const open = groupOf(current), sections = open.sections.filter(({id}) => id === 'notebook' ? notebook : id === 'curriculum' ? curriculum : true);
  const item = (key: string, target: WorkspaceSection, active: boolean, mark: 'page' | 'true', content: React.ReactNode) => {
    const props = {className: active ? 'is-active' : '', 'aria-current': active ? mark : undefined};
    return onPick && isTab(target) ? <button key={key} type="button" {...props} onClick={() => onPick(target)}>{content}</button> : <Link key={key} href={sectionHref(target)} {...props}>{content}</Link>;
  };
  return <nav className="wsp-menu" aria-label="업무 공간 메뉴">
    <div className="wsp-tabs">{WORKSPACE_GROUPS.map(group => {const Icon = ICONS[group.id]; return item(group.id, group.sections[0].id, group === open, sections.length > 1 ? 'true' : 'page', <><Icon size={16}/>{group.label}</>);})}</div>
    {sections.length > 1 && <div className="wsp-subtabs" role="group" aria-label={`${open.label} 안의 메뉴`}>{sections.map(({id, label}) => item(id, id, id === current, 'page', <>{label}{id === 'notebook' && <Lock size={12} aria-label="비밀번호로 잠김"/>}</>))}</div>}
  </nav>;
}
