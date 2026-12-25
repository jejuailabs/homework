/**
 * The menu of 업무 공간: five groups, each holding one or more sections. Pure data; icons are in nav.tsx.
 * A section keeps its own id and address, so old bookmarks and #hash links open the same screen in its new place.
 */
/** Sections that switch inside the workspace page and are addressed by #hash. */
export const WORKSPACE_TABS = ['home', 'calendar', 'timetable', 'day', 'lessons', 'folders'] as const;
export type WorkspaceTab = typeof WORKSPACE_TABS[number];
/** Sections that are pages of their own. */
export const SECTION_PAGES = {curriculum: '/teacher/curriculum', records: '/teacher/me/records', notebook: '/teacher/me/notebook', documents: '/teacher/me/documents', files: '/teacher/me/files'} as const;
export type WorkspaceSection = WorkspaceTab | keyof typeof SECTION_PAGES;
export const WORKSPACE_HOME = '/teacher/me/workspace';

type Group = {id: 'today' | 'calendar' | 'class' | 'day' | 'drawer'; label: string; sections: readonly {id: WorkspaceSection; label: string}[]};
export const WORKSPACE_GROUPS: readonly Group[] = [
  {id: 'today', label: '오늘', sections: [{id: 'home', label: '오늘'}]},
  {id: 'calendar', label: '달력', sections: [{id: 'calendar', label: '달력'}]},
  {id: 'class', label: '수업', sections: [{id: 'timetable', label: '시간표'}, {id: 'curriculum', label: '교육과정'}]},
  {id: 'day', label: '교실 하루', sections: [{id: 'day', label: '하루 한 장'}, {id: 'lessons', label: '수업 일지'}, {id: 'records', label: '학생별 기록'}, {id: 'notebook', label: '교무수첩'}]},
  {id: 'drawer', label: '업무 서랍', sections: [{id: 'folders', label: '업무 폴더'}, {id: 'documents', label: '공문처리'}, {id: 'files', label: '자료함'}]},
];
export const isTab = (id: string): id is WorkspaceTab => (WORKSPACE_TABS as readonly string[]).includes(id);
export const groupOf = (section: WorkspaceSection) => WORKSPACE_GROUPS.find(group => group.sections.some(item => item.id === section))!;
export const sectionHref = (id: WorkspaceSection) => isTab(id) ? id === 'home' ? WORKSPACE_HOME : `${WORKSPACE_HOME}#${id}` : SECTION_PAGES[id];
