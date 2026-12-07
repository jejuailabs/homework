/** 나의 독서 책장 (reading log): shared API contract between the student shelf, the teacher page and the family QR page. */

export type BookStatus = 'reading' | 'done' | 'paused';
/** A record a child writes for some pages: summary, feelings, explaining, imagining, or a question to keep. */
export type EntryKind = 'summary' | 'feeling' | 'explain' | 'imagine' | 'question';
export type CoverKind = 'photo' | 'drawing';
export type ExhibitState = 'none' | 'pending' | 'approved' | 'revision';
export type PostcardStyle = 'sunny' | 'forest' | 'sea' | 'night';
export type BerryMode = 'ask' | 'imagine' | 'recall';

/** Teacher switches for one class. Everything is off until the teacher turns it on. */
export type ReadingSettings = {
  enabled: boolean;
  berry: boolean;
  share: boolean;
  /** Questions a child can send to reading Berry per day. */
  berryDailyLimit: number;
};
export const DEFAULT_READING_SETTINGS: ReadingSettings = {enabled: false, berry: false, share: false, berryDailyLimit: 15};

export type Bookmark = {page: number; note: string; createdAt: string};

export type ReadingBook = {
  id: string; title: string; author: string; totalPages: number | null;
  status: BookStatus; startedOn: string; finishedOn: string | null;
  coverUrl: string | null; coverKind: CoverKind;
  lastPage: number; entryCount: number; quoteCount: number;
  bookmarks: Bookmark[];
  exhibit: {state: ExhibitState; feedback: string; entryIds: string[]; requestedAt: string | null; reviewedAt: string | null};
  createdAt: string; updatedAt: string;
};
export type ReadingEntry = {
  id: string; date: string; pageFrom: number | null; pageTo: number | null;
  kind: EntryKind; text: string; source: 'self' | 'berry'; createdAt: string; updatedAt: string;
  /** The child's own voice, kept as recorded; `transcript` is what the recognizer heard before any edits. */
  audio?: {url: string | null; seconds: number; transcript: string} | null;
};
export type ReadingQuote = {id: string; page: number | null; text: string; note: string; style: PostcardStyle; createdAt: string};
export type BerryMessage = {id: string; role: 'child' | 'berry'; text: string; mode: BerryMode; flag: 'safety' | 'offtopic' | null; createdAt: string};

/** A homework the child can hand in from the shelf. */
export type ReadingHomework = {id: string; title: string; description: string; dueAt: string | null; submitted: boolean; status: string | null};

export type ShelfResponse = {
  settings: ReadingSettings; books: ReadingBook[]; homework: ReadingHomework[];
  berryLeft: number | null; studentName: string;
};
export type BookResponse = {book: ReadingBook; entries: ReadingEntry[]; quotes: ReadingQuote[]; berry: BerryMessage[]; settings: ReadingSettings; berryLeft: number | null};

export type TeacherStudentRow = {
  id: string; name: string; number: number;
  reading: number; done: number; entries: number; lastWrittenAt: string | null;
};
export type TeacherPending = {studentId: string; studentName: string; book: ReadingBook; entries: ReadingEntry[]};
export type TeacherAlert = {id: string; studentId: string; studentName: string; bookTitle: string; reason: string; excerpt: string; createdAt: string; seen: boolean};
export type TeacherOverview = {
  classId: string; className: string; settings: ReadingSettings; shareUrl: string | null;
  students: TeacherStudentRow[]; pending: TeacherPending[]; alerts: TeacherAlert[];
};
export type TeacherStudentDetail = {student: {id: string; name: string; number: number}; books: (ReadingBook & {entries: ReadingEntry[]; berry: BerryMessage[]})[]};

/** What a family sees: approved books only, never the cover photo of a real book or Berry talk. */
export type PublicBook = {
  id: string; studentName: string; title: string; author: string; status: BookStatus;
  startedOn: string; finishedOn: string | null; drawingUrl: string | null; entries: Pick<ReadingEntry, 'id' | 'date' | 'pageFrom' | 'pageTo' | 'kind' | 'text'>[];
};
export type PublicShelf = {className: string; books: PublicBook[]};
