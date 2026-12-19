/**
 * Homework report: who handed in what, when, and how long after the homework was opened.
 * Pure (no server or browser imports). The teacher screen, the student screen, the printout and Berry all use these
 * numbers, so they can never disagree. Every day, month and hour is Korea Standard Time.
 *
 * - Time taken runs from opening the homework to the FIRST hand-in; "do it again" never makes it longer.
 * - The typical value is the median: one homework handed in days later would drag an average far away.
 * - "missing" needs a deadline that has passed. Without a deadline it is only "not yet".
 * - Homework a teacher put away (hidden) still counts, because putting finished work away is how teachers tidy up.
 *   Put away before anyone handed it in, it was never really given, so it is left out.
 */
export type HomeworkCellState = 'done' | 'late' | 'missing' | 'open';
export type HomeworkReview = 'waiting' | 'checked' | 'revision' | null;
export type ReportHomework = {id: string; title: string; createdAt: string; dueAt: string | null; archived: boolean; targets: number; submitted: number; medianHours: number | null};
/** `task` is the index into `homework`. */
export type HomeworkCell = {task: number; state: HomeworkCellState; review: HomeworkReview; at: string | null; hours: number | null};
export type HomeworkCounts = {total: number; submitted: number; late: number; missing: number; open: number; waiting: number; revision: number; rate: number | null; medianHours: number | null};
export type HomeworkTrend = {key: string; total: number; submitted: number; rate: number};
export type ReportPupil = {id: string; number: number; name: string; counts: HomeworkCounts; usualHour: number | null; cells: HomeworkCell[]; trend: HomeworkTrend[]};
export type HomeworkWatch = {id: string; reason: 'low' | 'drop'; recentRate: number; earlierRate: number | null; recentSubmitted: number; recentTotal: number};
export type HomeworkReport = {
  from: string; to: string; generatedAt: string; unit: 'week' | 'month';
  counts: HomeworkCounts; withDeadline: number; skipped: number;
  homework: ReportHomework[]; students: ReportPupil[]; trend: HomeworkTrend[]; hours: number[]; watch: HomeworkWatch[];
};
export type HomeworkReportInput = {
  from: string; to: string; now: string;
  roster: {id: string; number: number; name: string}[];
  assignments: {id: string; title: string; createdAt: string; dueAt: string | null; archived: boolean; targetStudentIds: string[]; submittedCount: number}[];
  submissions: {assignmentId: string; studentId: string; status: string; firstAt: string | null}[];
};

const DAY = 86_400_000, HOUR = 3_600_000, KST = 9 * HOUR;
const time = (value: unknown) => {const at = typeof value === 'string' ? Date.parse(value) : NaN; return Number.isFinite(at) ? at : null;};
const shifted = (value: unknown) => {const at = time(value); return at === null ? null : new Date(at + KST);};
export const seoulDay = (value: unknown) => shifted(value)?.toISOString().slice(0, 10) ?? '';
export const seoulHour = (value: unknown) => shifted(value)?.getUTCHours() ?? null;
const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
/** Both ends included. Null when it is not a real period. */
export const homeworkPeriod = (from: unknown, to: unknown) => isDay(from) && isDay(to) && from <= to ? {from, to} : null;

export type HomeworkPreset = 'week' | 'month' | 'lastMonth' | 'term' | 'all';
/** Term 1 is March–July and term 2 August–February, so both summer ends of a Korean school year fall on the right side. */
export function presetPeriod(preset: HomeworkPreset, today: string) {
  const year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7)), pad = (value: number) => String(value).padStart(2, '0');
  const date = new Date(`${today}T00:00:00Z`);
  if (preset === 'week') {date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7); return {from: date.toISOString().slice(0, 10), to: today};}
  if (preset === 'month') return {from: `${today.slice(0, 7)}-01`, to: today};
  if (preset === 'lastMonth') {const end = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10); return {from: `${end.slice(0, 7)}-01`, to: end};}
  if (preset === 'term') return {from: month >= 3 && month <= 7 ? `${year}-03-01` : `${month < 3 ? year - 1 : year}-${pad(8)}-01`, to: today};
  return {from: '2020-01-01', to: today};
}

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const percent = (part: number, whole: number) => whole ? Math.round(part / whole * 100) : null;

function countCells(cells: HomeworkCell[]): HomeworkCounts {
  const of = (test: (cell: HomeworkCell) => boolean) => cells.filter(test).length;
  const submitted = of(cell => cell.at !== null);
  return {
    total: cells.length, submitted, late: of(cell => cell.state === 'late'), missing: of(cell => cell.state === 'missing'), open: of(cell => cell.state === 'open'),
    waiting: of(cell => cell.review === 'waiting'), revision: of(cell => cell.review === 'revision'),
    rate: percent(submitted, cells.length), medianHours: median(cells.flatMap(cell => cell.hours === null ? [] : [cell.hours])),
  };
}
/** Monday of that week, or the first of that month. */
function bucketOf(day: string, unit: 'week' | 'month') {
  if (unit === 'month') return day.slice(0, 7);
  const date = new Date(`${day}T00:00:00Z`); date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}
function trendOf(cells: HomeworkCell[], homework: ReportHomework[], unit: 'week' | 'month'): HomeworkTrend[] {
  const buckets = new Map<string, {total: number; submitted: number}>();
  for (const cell of cells) {
    const key = bucketOf(seoulDay(homework[cell.task].createdAt), unit), bucket = buckets.get(key) ?? {total: 0, submitted: 0};
    bucket.total++; if (cell.at !== null) bucket.submitted++;
    buckets.set(key, bucket);
  }
  return [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([key, bucket]) => ({key, ...bucket, rate: percent(bucket.submitted, bucket.total)!}));
}
/** The hour a pupil hands in most often; three hand-ins at least, or it says nothing. */
function usualHourOf(cells: HomeworkCell[]) {
  const hours = cells.flatMap(cell => {const hour = seoulHour(cell.at); return hour === null ? [] : [hour];});
  if (hours.length < 3) return null;
  const tally = new Map<number, number>(); for (const hour of hours) tally.set(hour, (tally.get(hour) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

const WATCH_DAYS = 14, WATCH_MIN = 3, WATCH_LOW = 70, WATCH_DROP = 20;
/** Homework given less than a day ago, or still inside its deadline, says nothing about a pupil yet. */
function watchOf(pupil: ReportPupil, homework: ReportHomework[], endMs: number): HomeworkWatch | null {
  const settled = pupil.cells.filter(cell => {
    const task = homework[cell.task], due = time(task.dueAt);
    return cell.at !== null || (due === null ? time(task.createdAt)! <= endMs - DAY : due <= endMs);
  });
  const isRecent = (cell: HomeworkCell) => time(homework[cell.task].createdAt)! > endMs - WATCH_DAYS * DAY;
  const recent = settled.filter(isRecent), earlier = settled.filter(cell => !isRecent(cell));
  if (recent.length < WATCH_MIN) return null;
  const given = (cells: HomeworkCell[]) => cells.filter(cell => cell.at !== null).length;
  const recentRate = percent(given(recent), recent.length)!, earlierRate = earlier.length >= WATCH_MIN ? percent(given(earlier), earlier.length) : null;
  const reason = earlierRate !== null && earlierRate - recentRate >= WATCH_DROP ? 'drop' : recentRate < WATCH_LOW ? 'low' : null;
  return reason && {id: pupil.id, reason, recentRate, earlierRate, recentSubmitted: given(recent), recentTotal: recent.length};
}

export function buildHomeworkReport(input: HomeworkReportInput): HomeworkReport {
  const nowMs = time(input.now) ?? Date.now();
  const inPeriod = input.assignments.filter(task => {const day = seoulDay(task.createdAt); return !!day && day >= input.from && day <= input.to;});
  const given = inPeriod.filter(task => !(task.archived && task.submittedCount === 0)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const roster = [...input.roster].sort((a, b) => a.number - b.number || a.name.localeCompare(b.name));
  const submissions = new Map(input.submissions.map(row => [`${row.assignmentId}_${row.studentId}`, row]));
  const spanDays = given.length ? (time(given[given.length - 1].createdAt)! - time(given[0].createdAt)!) / DAY : 0, unit = spanDays <= 62 ? 'week' as const : 'month' as const;
  const homework: ReportHomework[] = given.map(task => ({id: task.id, title: task.title, createdAt: task.createdAt, dueAt: time(task.dueAt) === null ? null : task.dueAt, archived: task.archived, targets: 0, submitted: 0, medianHours: null}));
  const targets = given.map(task => new Set(task.targetStudentIds));
  const students: ReportPupil[] = roster.map(pupil => {
    const cells: HomeworkCell[] = [];
    homework.forEach((task, index) => {
      if (!targets[index].has(pupil.id)) return;
      const row = submissions.get(`${task.id}_${pupil.id}`), at = row ? time(row.firstAt) : null, due = time(task.dueAt);
      if (row && at !== null) {
        cells.push({task: index, state: due !== null && at > due ? 'late' : 'done', review: row.status === 'done' ? 'checked' : row.status === 'revision' ? 'revision' : 'waiting', at: row.firstAt, hours: Math.max(0, Math.round((at - time(task.createdAt)!) / HOUR * 100) / 100)});
      } else cells.push({task: index, state: due !== null && due < nowMs ? 'missing' : 'open', review: null, at: null, hours: null});
    });
    return {...pupil, counts: countCells(cells), usualHour: usualHourOf(cells), cells, trend: trendOf(cells, homework, unit)};
  });
  const all = students.flatMap(pupil => pupil.cells);
  homework.forEach((task, index) => {
    const counts = countCells(all.filter(cell => cell.task === index));
    Object.assign(task, {targets: counts.total, submitted: counts.submitted, medianHours: counts.medianHours});
  });
  const hours = Array<number>(24).fill(0);
  for (const cell of all) {const hour = seoulHour(cell.at); if (hour !== null) hours[hour]++;}
  const endMs = Math.min(nowMs, Date.parse(`${input.to}T00:00:00Z`) - KST + DAY);
  return {
    from: input.from, to: input.to, generatedAt: input.now, unit, counts: countCells(all), withDeadline: homework.filter(task => task.dueAt).length, skipped: inPeriod.length - given.length,
    homework, students, trend: trendOf(all, homework, unit), hours,
    watch: students.flatMap(pupil => watchOf(pupil, homework, endMs) ?? []).sort((a, b) => a.recentRate - b.recentRate),
  };
}

/** "25분", "6.9시간", "2.2일" — one short unit, the way a teacher would say it. */
export function hoursLabel(hours: number | null, en = false) {
  if (hours === null) return '–';
  const short = (value: number) => String(Math.round(value * 10) / 10);
  if (hours < 1) {const minutes = Math.max(1, Math.round(hours * 60)); return en ? `${minutes} min` : `${minutes}분`;}
  return hours < 48 ? en ? `${short(hours)} h` : `${short(hours)}시간` : en ? `${short(hours / 24)} days` : `${short(hours / 24)}일`;
}
/** "오후 8시" */
export function hourLabel(hour: number, en = false) {
  const twelve = hour % 12 || 12;
  return en ? `${twelve} ${hour < 12 ? 'am' : 'pm'}` : `${hour < 12 ? '오전' : '오후'} ${twelve}시`;
}
/** "12/15 20:31" in Korea time. */
export function stampLabel(value: string | null) {
  const at = shifted(value)?.toISOString();
  return at ? `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))} ${at.slice(11, 16)}` : '–';
}
export const dayLabel = (value: string | null) => stampLabel(value).split(' ')[0];
export const trendLabel = (key: string, en = false) => key.length === 7 ? en ? new Date(`${key}-01T00:00:00Z`).toLocaleString('en', {month: 'short', timeZone: 'UTC'}) : `${Number(key.slice(5))}월` : `${Number(key.slice(5, 7))}/${Number(key.slice(8))}${en ? '' : '~'}`;
