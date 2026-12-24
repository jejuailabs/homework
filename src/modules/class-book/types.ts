/** 문집 만들기: a print file and an e-book of a class, or of one child, made from exhibition artworks and the pictures a teacher adds for the book. */
export type BookKind = 'class' | 'student';
export type BookFormat = 'print' | 'ebook';
export type BookFileKind = 'print' | 'cover' | 'ebook';
export type BookInput = {
  kind: BookKind; studentId: string; template: string; from: string; to: string;
  title: string; teacher: string; letter: string; closing: string; formats: BookFormat[];
  skip: Skip;
  /** Only these works (the 문집 서랍); null takes everything that is not skipped. */
  only: string[] | null;
};
/** What the teacher left out: whole topics (later works of the topic stay out too) and single works. */
export type Skip = {topics: string[]; works: string[]};
export type Made = 'homework' | 'exhibition' | 'added';
/** One homework or one exhibition, or pictures added together. Works carry short names: there can be 2,000. */
export type TopicWork = {key: string; title: string; who: string; studentId: string; date: string; video?: true; text?: true; sound?: true};
export type Topic = {key: string; title: string; room: string; made: Made; date: string; works: TopicWork[]; tags?: string[]};
export type TopicList = {topics: Topic[]; skip: Skip; drawer: string[]};
/** What lies in a class's 문집 서랍, for its picture on 작품전시. */
export type DrawerLook = {count: number; latest: WorkView[]};
export type WorkView = {key: string; thumb: string; full: string; video: string; text: string};
export type AddFile = {type: string; size: number; studentId: string};
export type AddSlot = {id: string; uploadUrl: string; uploadHeaders: Record<string, string>};
export type JobStatus = 'queued' | 'working' | 'ready' | 'failed';
export type BookJobView = {
  id: string; title: string; kind: BookKind; studentName: string; status: JobStatus; createdAt: string; startedAt: string; finishedAt: string; expiresAt: string;
  works: number; pages: number; percent: number; joining: boolean;
  /** Seconds the whole job was expected to take when it was ordered. */
  estimate: number;
  files: {kind: BookFileKind; size: number; pages: number}[]; spine: number;
  message: string; broken: string[]; retryable: boolean;
};
export type BookStudent = {id: string; name: string; number: number; works: number};
export type BookHome = {classId: string; className: string; students: BookStudent[]; works: number; ready: boolean; jobs: BookJobView[]; keepDays: number; jobLimit: number};
export type BookPreview = {works: number; pages: number; estimate: number; html: string};

/** The ten designs; each has a file of the same name in print/. */
export const TEMPLATES: {id: string; name: string; note: string}[] = [
  {id: 'gallery', name: '갤러리', note: '미술관 도록처럼 넓은 여백'},
  {id: 'scrapbook', name: '스크랩북', note: '모눈종이와 폴라로이드'},
  {id: 'magazine', name: '매거진', note: '큰 제목과 강한 색'},
  {id: 'jeju', name: '제주', note: '오름과 바다'},
  {id: 'minimal', name: '미니멀', note: '격자와 흰 여백'},
  {id: 'classic', name: '클래식', note: '남색과 금색 졸업앨범'},
  {id: 'picturebook', name: '그림책', note: '수채 물감과 아치 창'},
  {id: 'newspaper', name: '학급신문', note: '신문 기사처럼'},
  {id: 'riso', name: '리소', note: '망점과 형광색'},
  {id: 'notebook', name: '공책', note: '줄 공책과 손글씨'},
];
