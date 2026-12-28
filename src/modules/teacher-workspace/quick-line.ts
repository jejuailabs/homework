import {addDays} from './shared';
import {firstDay, repeatInput} from './repeat';
import type {CalendarKind, RepeatRule} from './types';

/**
 * 한 줄 적기: reads one Korean sentence as a schedule entry or a to-do. Rules only, no model call, so it answers while typing.
 * It never saves anything; the screen shows what was read and the teacher can change it first.
 */
export type QuickLine = {
  as: 'event' | 'todo';
  /** The sentence without its date and time. */
  title: string;
  /** For a to-do, which has no time of its own: the time stays in the words ("3시까지 성적 입력"). */
  todoText: string;
  date: string | null; endDate: string | null;
  time: string | null; endTime: string | null;
  kind: CalendarKind;
  /** "매주 화요일", "매달 둘째 금요일". `date` is then its first day. */
  repeat: RepeatRule | null;
  /** Words of repetition were seen but not understood. Only one entry is made; the screen says so. */
  unread: boolean;
};

const DAY_NAMES = '일월화수목금토';
const RANGE = /^\s*(?:~|〜|–|-|부터|에서)\s*/;
// What may follow a date or time word: a particle, then a space, punctuation or the end.
const TAIL = '(?=\\s|$|[,.~〜–\\-()\\[\\]·]|까지|부터|에서|에|은|는|\\d)';
const dayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const monday = (date: string) => addDays(date, -((dayOf(date) + 6) % 7));
function ymd(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : null;
}
/** Without a year, a date more than a month behind means the coming year (12월에 적는 "1월 5일"). */
function monthDay(month: number, day: number, from: string): string | null {
  const year = Number(from.slice(0, 4)), here = ymd(year, month, day);
  return here && here >= addDays(from, -31) ? here : ymd(year + 1, month, day) ?? here;
}
/** A bare "25일": this month, or next month once it has passed. */
function dayOnly(day: number, from: string): string | null {
  const year = Number(from.slice(0, 4)), month = Number(from.slice(5, 7)), here = ymd(year, month, day);
  return here && here >= from ? here : month === 12 ? ymd(year + 1, 1, day) : ymd(year, month + 1, day);
}

type Reader = [RegExp, (match: RegExpExecArray, from: string) => string | null];
const word = (body: string) => new RegExp(`(^|[\\s,(])(?:${body})${TAIL}`);
const RELATIVE: Record<string, number> = {오늘: 0, 내일: 1, 모레: 2, 내일모레: 2, 글피: 3};
const WEEKS: Record<string, number> = {이번주: 0, 금주: 0, 다음주: 1, 담주: 1, 차주: 1, 다다음주: 2};
const COUNTS: Record<string, number> = {하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 일주일: 7};
const READERS: Reader[] = [
  [word('(\\d{4})(?:년\\s*|[-./]\\s*)(\\d{1,2})(?:월\\s*|[-./]\\s*)(\\d{1,2})일?\\.?'), m => ymd(+m[2], +m[3], +m[4])],
  [word('(\\d{1,2})월\\s*(\\d{1,2})일'), (m, from) => monthDay(+m[2], +m[3], from)],
  [/(^|[\s,(])(\d{1,2})월\s*(\d{1,2})(?=\s*[~〜–-]\s*\d)/, (m, from) => monthDay(+m[2], +m[3], from)],
  [word('(\\d{1,2})\\/(\\d{1,2})'), (m, from) => monthDay(+m[2], +m[3], from)],
  // 12.25.(금): a dot alone is too close to a decimal, so the closing dot or the weekday must be there.
  [/(^|[\s,(])(\d{1,2})\.\s?(\d{1,2})(?:\.(?!\d)|(?=\s?\([일월화수목금토]\)))/, (m, from) => monthDay(+m[2], +m[3], from)],
  [word('(내일모레|오늘|내일|모레|글피)'), (m, from) => addDays(from, RELATIVE[m[2]])],
  [word('(이번\\s?주|금주|다음\\s?주|담주|차주|다다음\\s?주)\\s*([일월화수목금토])(?:요일)?'), (m, from) => addDays(monday(from), WEEKS[m[2].replace(/\s/g, '')] * 7 + (DAY_NAMES.indexOf(m[3]) + 6) % 7)],
  [word('([일월화수목금토])요일'), (m, from) => addDays(from, (DAY_NAMES.indexOf(m[2]) - dayOf(from) + 7) % 7)],
  [word('(이번|다음)\\s?달\\s*(\\d{1,2})일'), (m, from) => {const month = Number(from.slice(5, 7)) + (m[2] === '다음' ? 1 : 0), year = Number(from.slice(0, 4)); return month > 12 ? ymd(year + 1, 1, +m[3]) : ymd(year, month, +m[3]);}],
  [word('(\\d{1,3})일\\s?(?:뒤|후)'), (m, from) => addDays(from, +m[2])],
  [word('(\\d{1,2})주(?:일)?\\s?(?:뒤|후)'), (m, from) => addDays(from, +m[2] * 7)],
  [word('(하루|이틀|사흘|나흘|일주일)\\s?(?:뒤|후)'), (m, from) => addDays(from, COUNTS[m[2]])],
  [word('(\\d{1,2})일'), (m, from) => dayOnly(+m[2], from)],
  [/(^|[\s,(])(\d{1,2})(?=\s*[~〜–-]\s*\d{1,2}일)/, (m, from) => dayOnly(+m[2], from)],
];
type Found<T> = {start: number; end: number; value: T};
/** The earliest date in the text; where two readings start together the longer one wins ("다음 주 화요일" over "화요일"). */
function firstDate(text: string, from: string): Found<string> | null {
  let best: Found<string> | null = null;
  for (const [pattern, read] of READERS) {
    const match = pattern.exec(text), value = match && read(match, from);
    if (!match || !value) continue;
    const start = match.index + match[1].length, end = match.index + match[0].length;
    if (!best || start < best.start || (start === best.start && end > best.end)) best = {start, end, value};
  }
  return best;
}
const skip = (text: string, at: number, pattern: RegExp) => at + (pattern.exec(text.slice(at))?.[0].length ?? 0);
const WEEKDAY_NOTE = /^\s?\((?:[일월화수목금토])(?:요일)?\)/;
const DATE_PARTICLE = /^(?:에는|에|은|는)(?=\s|$|,)/;

type DateRead = {start: number; end: number; from: string; to: string; until: boolean};
function readDates(text: string, today: string): DateRead | null {
  const first = firstDate(text, today);
  if (!first) return null;
  let end = skip(text, first.end, WEEKDAY_NOTE);
  const joint = RANGE.exec(text.slice(end));
  if (joint) {
    const at = end + joint[0].length, rest = text.slice(at), next = firstDate(rest, first.value);
    let second: Found<string> | null = next?.start === 0 ? next : null;
    if (!second) {
      // "12/25~27" and "화~목": only right after a range mark, and never the hour of "12/25 - 3시".
      const bare = /^(\d{1,2})(?=\s|$|\(|까지)/.exec(rest), weekday = /^([일월화수목금토])(?=\s|$|\(|까지)/.exec(rest);
      const value = bare ? dayOnly(+bare[1], first.value) : weekday ? addDays(first.value, (DAY_NAMES.indexOf(weekday[1]) - dayOf(first.value) + 7) % 7) : null;
      if (value) second = {start: 0, end: (bare ?? weekday)![0].length, value};
    }
    if (second && second.value > first.value) {
      end = skip(text, skip(text, at + second.end, WEEKDAY_NOTE), /^\s?까지(?:는)?/);
      return {start: first.start, end: skip(text, end, DATE_PARTICLE), from: first.value, to: second.value, until: false};
    }
  }
  const until = /^\s?까지(?:는)?/.exec(text.slice(end));
  if (until) return {start: first.start, end: end + until[0].length, from: first.value, to: first.value, until: true};
  end = skip(text, end, /^부터(?=\s|$)/);
  return {start: first.start, end: skip(text, end, DATE_PARTICLE), from: first.value, to: first.value, until: false};
}

const HALF = '(오전|오후|아침|낮|저녁|밤|새벽)?\\s?';
const CLOCK = new RegExp(`(^|[\\s,(])${HALF}(?:(\\d{1,2}):(\\d{2})|(\\d{1,2})시(?!간)(?:\\s?(\\d{1,2})분|\\s?(반)(?=\\s|$|까지|부터|에|[~〜–-]))?)`);
const HOUR_RANGE = new RegExp(`(^|[\\s,(])${HALF}(\\d{1,2})(?=\\s*[~〜–-]\\s*(?:오전|오후)?\\s?\\d{1,2}(?:시(?!간)|:\\d{2}))`);
const minutes = (hour: number, minute: number) => hour * 60 + minute;
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
/** Without 오전/오후, 1~6시 is the afternoon: that is when a school day's meetings are. */
function toMinutes(half: string | undefined, hour: number, minute: number): number | null {
  if (hour > 23 || minute > 59) return null;
  if (half === '오전' || half === '아침' || half === '새벽') return minutes(hour === 12 ? 0 : hour, minute);
  if (half) return minutes(hour < 12 && !(half === '낮' && hour >= 10) ? hour + 12 : hour, minute);
  return minutes(hour >= 1 && hour <= 6 ? hour + 12 : hour, minute);
}
type TimeRead = {start: number; end: number; time: string; endTime: string | null; until: boolean};
function readTimes(text: string): TimeRead | null {
  const full = CLOCK.exec(text), short = HOUR_RANGE.exec(text), match = short && (!full || short.index <= full.index) ? short : full;
  if (!match) return null;
  const hour = Number(match[3] ?? match[5]), begin = toMinutes(match[2], hour, Number(match[4] ?? match[6] ?? (match[7] ? 30 : 0)));
  if (begin === null) return null;
  // The half-day word is optional, so the space before it may sit inside the match.
  const start = match.index + match[1].length;
  let end = match.index + match[0].length, endTime: string | null = null;
  const joint = RANGE.exec(text.slice(end));
  if (joint) {
    const at = end + joint[0].length, second = CLOCK.exec(text.slice(at));
    if (second?.index === 0 && !second[1]) {
      const h = Number(second[3] ?? second[5]), m = Number(second[4] ?? second[6] ?? (second[7] ? 30 : 0));
      let close = second[2] ? toMinutes(second[2], h, m) : h > 23 || m > 59 ? null : minutes(h, m);
      // "오전 10시~2시": the earliest reading of the end that comes after the start.
      if (close !== null && !second[2] && close <= begin && h < 12) close += 720;
      if (close !== null && close > begin && close < 1440) {endTime = clock(close); end = skip(text, at + second[0].length, /^\s?까지/);}
    }
  }
  const until = !endTime && /^\s?까지/.test(text.slice(end));
  if (!until && !endTime) end = skip(text, end, /^부터(?=\s|$)/);
  return {start, end: skip(text, end, DATE_PARTICLE), time: clock(begin), endTime, until};
}

const WEEKDAYS = '[일월화수목금토](?:요일)?(?:\\s?[,·/]?\\s?[일월화수목금토](?:요일)?)*';
const NTHS: Record<string, number> = {첫: 1, 첫째: 1, 첫번째: 1, 둘째: 2, 두번째: 2, 셋째: 3, 세번째: 3, 넷째: 4, 네번째: 4, 마지막: -1};
const NTH_WORDS = '(첫\\s?번째|두\\s?번째|세\\s?번째|네\\s?번째|첫째|둘째|셋째|넷째|첫|마지막)\\s?(?:주\\s?)?';
const END = '(?=\\s|$|[,.~〜–\\-()]|까지|에|은|는|\\d)';
const dayNumbers = (words: string) => [...words.replace(/요일/g, '')].map(name => DAY_NAMES.indexOf(name)).filter(day => day >= 0);
type RepeatReader = [RegExp, (match: RegExpExecArray) => {rule: object; month?: number}];
const start = (body: string) => new RegExp(`(^|[\\s,(])(?:${body})${END}`);
const REPEATS: RepeatReader[] = [
  [start(`(매주|매\\s?주마다|격주|격주로|\\d{1,2}주마다)\\s?(${WEEKDAYS})(?:마다)?`), m => ({rule: {unit: 'week', every: weeksOf(m[2]), days: dayNumbers(m[3])}})],
  [start('([일월화수목금토])요일마다'), m => ({rule: {unit: 'week', days: dayNumbers(m[2])}})],
  [start(`(매달|매월)\\s?${NTH_WORDS}([일월화수목금토])요일(?:마다)?`), m => ({rule: {unit: 'month', nth: NTHS[m[3].replace(/\s/g, '')], weekday: DAY_NAMES.indexOf(m[4])}})],
  [start('(?:매달|매월)\\s?(?:말일|마지막\\s?날)'), () => ({rule: {unit: 'month', day: 31}})],
  [start('(?:매달|매월)\\s?(\\d{1,2})일(?:마다)?'), m => ({rule: {unit: 'month', day: +m[2]}})],
  [start('(?:매년|해마다)\\s?(\\d{1,2})월\\s?(\\d{1,2})일(?:마다)?'), m => ({rule: {unit: 'year', day: +m[3]}, month: +m[2]})],
  [start('(?:평일마다|평일\\s?매일|매일\\s?평일|주중\\s?매일)'), () => ({rule: {unit: 'week', days: [1, 2, 3, 4, 5]}})],
  [start('(?:매일|날마다)'), () => ({rule: {unit: 'week', days: [0, 1, 2, 3, 4, 5, 6]}})],
  // Without a day named, the day it starts on is the one that comes back.
  [start('(매주|격주|\\d{1,2}주마다)'), m => ({rule: {unit: 'week', every: weeksOf(m[2])}})],
  [start('(?:매달|매월)'), () => ({rule: {unit: 'month'}})],
];
const weeksOf = (words: string) => words.startsWith('격주') ? 2 : Number(/^\d+/.exec(words)?.[0] ?? 1);
const REPEAT_WORDS = /매주|매월|매달|매일|매년|격주|해마다|(?:일|주|달|월)마다/;
type RepeatRead = {rest: string; from: string; repeat: RepeatRule; until: boolean};
/** Takes the words of repetition and its start and end out of the sentence. A rule that names no real day is not read. */
function readRepeat(text: string, today: string): RepeatRead | null {
  for (const [pattern, read] of REPEATS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const {rule, month} = read(match), at = match.index + match[1].length, after = match.index + match[0].length;
    const due = /^\s?까지(?:는)?/.exec(text.slice(after)), rest = cut(text, at, skip(text, after + (due?.[0].length ?? 0), DATE_PARTICLE));
    // "12월까지" ends with that month.
    const monthEnd = /(^|[\s,(])(\d{1,2})월\s?(?:말\s?)?까지(?:는)?/.exec(rest), dates = monthEnd ? null : readDates(rest, today);
    let left = rest, from = today, until: string | null = null;
    if (monthEnd) {
      const first = monthDay(+monthEnd[2], 1, addDays(`${today.slice(0, 7)}-01`, 31));
      if (first) {until = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10); left = cut(rest, monthEnd.index + monthEnd[1].length, monthEnd.index + monthEnd[0].length);}
    } else if (dates) {left = cut(rest, dates.start, dates.end); if (dates.until) until = dates.to; else {from = dates.from; if (dates.to > dates.from) until = dates.to;}}
    try {
      const anchor = month ? monthDay(month, (rule as {day: number}).day, addDays(from, 31)) : from;
      const repeat = anchor && repeatInput({...rule, until}, anchor), first = repeat && firstDay(repeat, anchor);
      if (first) return {rest: left, from: first, repeat, until: !!due};
    } catch {}
    return null;
  }
  return null;
}

const KINDS: [CalendarKind, RegExp][] = [
  ['deadline', /마감|제출|기한/], ['meeting', /회의|협의|다모임|면담|상담/], ['lesson', /수업|차시/],
  ['personal', /병원|치과|약속|생일|연가|병가|휴가|개인/],
];
const cut = (text: string, start: number, end: number) => `${text.slice(0, start)} ${text.slice(end)}`;
const tidy = (text: string) => text
  .replace(/\s*(?:추가|등록|저장|메모|기록)?\s?(?:해|넣어|적어)\s?(?:줘|주세요)[.!]?\s*$/, '')
  .replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,·:~–-]+|[\s,·:~–-]+$/g, '');

export function parseQuickLine(input: string, today: string): QuickLine | null {
  const text = input.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const again = readRepeat(text, today), dates: DateRead | null = again ? {start: 0, end: 0, from: again.from, to: again.from, until: again.until} : readDates(text, today);
  const rest = again ? again.rest : dates ? cut(text, dates.start, dates.end) : text;
  const time = readTimes(rest), days = dates && dates.to > dates.from;
  // A stretch of days with only a start time has no clear end, so it stays a whole-day entry and the time stays in the title.
  const timed = time && !(days && !time.endTime) ? time : null;
  const words = tidy(rest), title = tidy(timed ? cut(rest, timed.start, skip(rest, timed.end, /^\s?까지/)) : rest);
  // "금요일까지 성적 입력" is something to finish, not something that happens then.
  const until = !!dates?.until || !!time?.until, as = !again && (until || (!dates && !timed)) ? 'todo' : 'event';
  return {
    as, title, todoText: words, date: dates?.from ?? (time ? today : null), endDate: dates?.to ?? (time ? today : null),
    time: timed?.time ?? null, endTime: timed?.endTime ?? null,
    kind: until ? 'deadline' : KINDS.find(([, pattern]) => pattern.test(title))?.[0] ?? 'school',
    repeat: again?.repeat ?? null, unread: !again && REPEAT_WORDS.test(text),
  };
}

/** Body for POST /api/workspace/calendar. */
export function eventBody(line: Pick<QuickLine, 'title' | 'kind' | 'time' | 'endTime'> & {date: string; endDate: string; repeat?: RepeatRule | null}) {
  const {title, kind, date, endDate, time, endTime} = line, repeat = line.repeat ? {repeat: line.repeat} : {};
  if (!time) return {title, kind, allDay: true, start: date, end: endDate, ...repeat};
  return {title, kind, allDay: false, start: `${date} ${time}`, ...(endTime ? {end: `${endDate} ${endTime}`} : {}), ...repeat};
}
