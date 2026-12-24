/** Teacher workspace: time, lessons and work folders. Server-only storage under teacherWorkspaces/{uid}. */
export const CALENDAR_KINDS = ['school', 'lesson', 'meeting', 'personal', 'deadline'] as const;
export type CalendarKind = typeof CALENDAR_KINDS[number];
export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {school: '학교', lesson: '수업', meeting: '회의', personal: '개인', deadline: '마감'};
export const WORKSPACE_SOURCES = ['form', 'import', 'chat', 'activity'] as const;
export type WorkspaceSource = typeof WORKSPACE_SOURCES[number];
export const FOLDER_KINDS = ['class', 'admin', 'assessment', 'event', 'training', 'etc'] as const;
export type FolderKind = typeof FOLDER_KINDS[number];
export const FOLDER_KIND_LABELS: Record<FolderKind, string> = {class: '학급', admin: '행정', assessment: '평가', event: '행사', training: '연수', etc: '기타'};
export const ITEM_TYPES = ['note', 'file', 'checklist', 'link'] as const;
export type ItemType = typeof ITEM_TYPES[number];
export const ITEM_TYPE_LABELS: Record<ItemType, string> = {note: '메모', file: '파일', checklist: '체크리스트', link: '링크'};
export type Sensitivity = 'normal' | 'sensitive';
export type WorkspaceStudentRef = {classId: string; studentId: string};

/**
 * 반복 규칙. Weeks: every n weeks on `days` (0 = 일요일). Months: every n months on day `day` (31 = the last day), or on the
 * `nth` `weekday` (-1 = the last one). 매년 is every 12 months. `until` is the last date it may fall on.
 */
export type RepeatRule = {unit: 'week'; every: number; days: number[]; until: string | null}
  | {unit: 'month'; every: number; day: number; until: string | null}
  | {unit: 'month'; every: number; nth: number; weekday: number; until: string | null};
/** `repeat` is set on every day of a repeating event; its id is then "{event id}@{date}" and `firstDate` is when the series began. */
export type CalendarEvent = {
  id: string; title: string; start: string; end: string; allDay: boolean; kind: CalendarKind; classId: string | null;
  source: WorkspaceSource; pending: boolean; startDate: string; endDate: string; readOnly?: boolean; assignmentId?: string; repeat?: RepeatRule; firstDate?: string;
};
/** `once` marks a lesson that differs on that date only (오늘만 시간표); `note` says why. Both are set when reading, never stored in the weekly table. */
export type TimetableSlot = {day: number; period: number; subject: string; room?: string; classId?: string; once?: true; note?: string};
/** One period changed on one date. An empty subject means there is no lesson that period. */
export type DayCell = {period: number; subject: string; room?: string; classId?: string; note?: string};
export type TimetableDay = {date: string; cells: DayCell[]};
/**
 * `slots` is the week as it is actually taught: the weekly table with the one-day changes applied.
 * `regular` is the weekly table alone, for editing it, comparing weeks and copying it somewhere permanent.
 */
export type Timetable = {weekKey: string; slots: TimetableSlot[]; regular: TimetableSlot[]; days: TimetableDay[]; source: WorkspaceSource | null; inheritedFrom: string | null; updatedAt: string | null};
export type LessonEntry = {id: string; period?: number; subject: string; unit?: string; note: string; source: WorkspaceSource; pending: boolean};
export type LessonDay = {date: string; entries: LessonEntry[]; updatedAt: string};
export type WorkFolder = {id: string; name: string; kind: FolderKind; parentId: string | null; createdAt: string};
export type ChecklistItem = {text: string; done: boolean};
export type WorkFileMeta = {fileId: string; fileName: string; contentType: string; size: number};
/** List view: never carries the body. */
export type WorkItemSummary = {
  id: string; folderId: string; type: ItemType; title: string; dueAt: string | null; tags: string[]; classId: string | null;
  sensitivity: Sensitivity; source: WorkspaceSource; pending: boolean; hasFile: boolean; updatedAt: string;
};
export type WorkItem = WorkItemSummary & {body: string; url: string | null; checklist: ChecklistItem[]; students: WorkspaceStudentRef[]; file: WorkFileMeta | null; createdAt: string};

/** Write-side event log line. Summaries are generic: no student names, no bodies, no titles. */
export const WORKSPACE_EVENT_TYPES = [
  'calendar.created', 'calendar.updated', 'calendar.deleted', 'calendar.imported', 'calendar.confirmed',
  'timetable.saved', 'lesson.saved', 'lesson.confirmed',
  'folder.created', 'folder.updated', 'folder.deleted',
  'item.created', 'item.updated', 'item.deleted', 'item.confirmed', 'item.file',
  'notebook.created', 'notebook.confirmed', 'workspace.exported',
] as const;
export type WorkspaceEventType = typeof WORKSPACE_EVENT_TYPES[number];
export type WorkspaceLogEvent = {id: string; type: WorkspaceEventType; at: string; ref: {collection: string; id: string}; summary: string; sensitive: boolean};
