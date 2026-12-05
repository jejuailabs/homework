import type {DayNote} from './engine';

/**
 * 학교 학사일정(공개 자료) 읽기와 합치기. 계산만 하고 저장·네트워크는 school-server.ts가 한다.
 * - 나이스 학사일정(SchoolSchedule): AA_YMD 날짜, EVENT_NM 행사명, SBTR_DD_SC_NM 수업공제일(공휴일·휴업일·해당없음),
 *   학년별 행사 여부(ONE_GRADE_EVENT_YN … SIX_GRADE_EVENT_YN: Y / N / *). 2026-12-02 실제 응답으로 확인.
 * - 공휴일(한국천문연구원 특일 정보 getRestDeInfo): locdate, dateName, isHoliday. 법정 공휴일은 이쪽이 이긴다.
 */
export type SchoolRef = {atpt: string; code: string; name: string; kind?: string; address?: string};
export type NeisRow = {AA_YMD?: string; EVENT_NM?: string; SBTR_DD_SC_NM?: string} & Partial<Record<typeof GRADE_FLAGS[number], string>>;
export type HolidayRow = {locdate?: string | number; dateName?: string; isHoliday?: string};

const GRADE_FLAGS = ['ONE_GRADE_EVENT_YN', 'TW_GRADE_EVENT_YN', 'THREE_GRADE_EVENT_YN', 'FR_GRADE_EVENT_YN', 'FIV_GRADE_EVENT_YN', 'SIX_GRADE_EVENT_YN'] as const;
const ATPT = /^[A-Z][0-9]{2}$/, CODE = /^[0-9]{7}$/;

export class SchoolError extends Error {constructor(message: string, public status = 400) {super(message);}}
export function schoolInput(value: unknown): SchoolRef {
  const data = (value ?? {}) as Record<string, unknown>;
  const atpt = String(data.atpt ?? ''), code = String(data.code ?? ''), name = String(data.name ?? '').trim().slice(0, 60);
  if (!ATPT.test(atpt) || !CODE.test(code) || !name) throw new SchoolError('학교를 다시 골라 주세요.');
  return {atpt, code, name};
}

const ymd = (value: unknown) => {const text = String(value ?? ''); return /^\d{8}$/.test(text) ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : null;};
const weekday = (date: string) => {const day = new Date(`${date}T00:00:00Z`).getUTCDay(); return day === 0 ? 7 : day;};
const clean = (text: unknown) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);

/** 이 학년에 해당하는 행사인지. 학년 표시가 없거나(*) 모두 비었으면 전교 행사로 본다. */
function forGrade(row: NeisRow, grade: number) {
  const flags = GRADE_FLAGS.map(flag => row[flag]);
  if (!flags.some(flag => flag === 'Y' || flag === 'N')) return true;
  return grade >= 1 && grade <= 6 ? flags[grade - 1] === 'Y' : true;
}

/**
 * 나이스 행 → 교육과정 학사일정(DayNote). 주말은 버린다(토요휴업일 등). 수업공제일이 공휴일이면 공휴일,
 * 휴업일이면 이름에 "방학"이 있을 때 방학, 아니면 재량휴업. 수업하는 행사는 이 학년 것만 행사로 남긴다.
 */
export function neisDays(rows: NeisRow[], grade: number): DayNote[] {
  const out = new Map<string, DayNote>(), rank = {holiday: 3, vacation: 2, off: 2, event: 1};
  for (const row of rows) {
    const date = ymd(row.AA_YMD), name = clean(row.EVENT_NM), kind = String(row.SBTR_DD_SC_NM ?? '');
    if (!date || !name || weekday(date) > 5) continue;
    const note: DayNote | null = kind === '공휴일' ? {date, kind: 'holiday', name}
      : kind === '휴업일' ? {date, kind: /방학/.test(name) ? 'vacation' : 'off', name}
      : forGrade(row, grade) && !/휴업일$/.test(name) ? {date, kind: 'event', name} : null;
    if (!note) continue;
    const before = out.get(date);
    if (!before || rank[note.kind] > rank[before.kind]) out.set(date, note);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 공휴일 행 → 공휴일(DayNote). isHoliday가 Y인 평일만. */
export function holidayDays(rows: HolidayRow[]): DayNote[] {
  const out = new Map<string, DayNote>();
  for (const row of rows) {
    const date = ymd(row.locdate), name = clean(row.dateName);
    if (!date || !name || row.isHoliday !== 'Y' || weekday(date) > 5) continue;
    out.set(date, {date, kind: 'holiday', name});
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 공휴일은 천문연구원 값이 이긴다(학교가 바꿀 수 없는 날). 나머지는 나이스 값. */
export function schoolDays(neis: DayNote[], holidays: DayNote[]): DayNote[] {
  const out = new Map(neis.map(day => [day.date, day]));
  for (const day of holidays) out.set(day.date, day);
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 받아 온 학교 일정을 선생님 계획에 얹는다. 선생님이 직접 넣은 날(공휴일 아닌 메모)은 지키고, 비어 있거나
 * 공휴일만 있던 날만 채운다. 학년도 밖 날짜는 버린다. 몇 날을 새로 넣었는지 같이 돌려준다.
 */
export function mergeSchoolDays(current: DayNote[], incoming: DayNote[], startsOn: string, endsOn: string) {
  const byDate = new Map(current.map(day => [day.date, day]));
  let added = 0, kept = 0;
  for (const day of incoming) {
    if (day.date < startsOn || day.date > endsOn) continue;
    const before = byDate.get(day.date);
    if (before && before.kind !== 'holiday') {kept++; continue;}
    if (!before || before.kind !== day.kind || before.name !== day.name) added++;
    byDate.set(day.date, day);
  }
  return {days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), added, kept};
}

/**
 * 다시 받을 때인지. 매일 보지 않는다: 처음 한 번, 그리고 학기 초(3월 1일, 8월 1일)를 지난 뒤 한 번씩.
 * 선생님이 [다시 받기]를 누르면 10분에 한 번까지 바로 받는다.
 */
export function needsRefresh(fetchedAt: string | null | undefined, now: Date, force = false) {
  if (!fetchedAt) return true;
  const last = Date.parse(fetchedAt);
  if (Number.isNaN(last)) return true;
  if (force) return now.getTime() - last > 10 * 60_000;
  const year = Number(new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric'}).format(now));
  const marks = [`${year}-03-01`, `${year}-08-01`].map(date => Date.parse(`${date}T00:00:00+09:00`)).filter(mark => mark <= now.getTime());
  return marks.some(mark => last < mark);
}

/** 학년도(3월 시작) → 나이스 조회 기간. */
export const academicRange = (year: number) => ({from: `${year}0301`, to: `${year + 1}0228`});
