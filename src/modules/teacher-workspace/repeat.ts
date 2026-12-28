import {WorkspaceError, addDays, daysBetween, isoDate, seoulDate} from './shared';
import type {RepeatRule} from './types';

/**
 * 반복 일정: one rule is stored on the first event and spread out when it is read. Pure date arithmetic on Seoul dates;
 * Korea has no daylight saving, so every occurrence keeps its clock time by moving whole days.
 */
export const MAX_REPEAT_DAYS = 7, MAX_SKIPS = 400, NO_END = '9999-12-31';
const DAY_MS = 86_400_000, DAY_NAMES = '일월화수목금토', NTH: Record<string, string> = {'1': '첫째', '2': '둘째', '3': '셋째', '4': '넷째', '-1': '마지막'};
/** The longest gap between two occurrences is a year; two and a bit covers every rule. */
const SCAN_DAYS = 800;
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const dom = (date: string) => Number(date.slice(8));
const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const lastDom = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
const monday = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));
/** Which one of its weekday a date is within the month: 1 to 4, or -1 when only "마지막" describes it. */
export const nthOf = (date: string) => {const nth = Math.ceil(dom(date) / 7); return nth > 4 ? -1 : nth;};
export const isLastWeek = (date: string) => dom(date) + 7 > lastDom(date);

type Series = {repeat: RepeatRule; startDate: string; skip?: readonly string[]};
export function occursOn({repeat, startDate, skip}: Series, date: string): boolean {
  if (date < startDate || (repeat.until && date > repeat.until) || skip?.includes(date)) return false;
  if (repeat.unit === 'week') return repeat.days.includes(weekdayOf(date)) && daysBetween(monday(startDate), monday(date)) / 7 % repeat.every === 0;
  if ((monthIndex(date) - monthIndex(startDate)) % repeat.every !== 0) return false;
  // 31일이 없는 달은 그 달의 마지막 날.
  if ('day' in repeat) return dom(date) === Math.min(repeat.day, lastDom(date));
  return weekdayOf(date) === repeat.weekday && (repeat.nth === -1 ? isLastWeek(date) : Math.ceil(dom(date) / 7) === repeat.nth);
}
export function occurrences(series: Series, from: string, to: string): string[] {
  const dates: string[] = [], end = series.repeat.until && series.repeat.until < to ? series.repeat.until : to;
  for (let date = from > series.startDate ? from : series.startDate; date <= end; date = addDays(date, 1)) if (occursOn(series, date)) dates.push(date);
  return dates;
}
/** The first occurrence on or after a date, or null when the series is over. */
export function nextOccurrence(series: Series, from: string): string | null {
  let date = from > series.startDate ? from : series.startDate;
  for (let i = 0; i < SCAN_DAYS && !(series.repeat.until && date > series.repeat.until); i++, date = addDays(date, 1)) if (occursOn(series, date)) return date;
  return null;
}

/** Where a new series begins: the soonest day its rule names. "3주마다 월요일" written on a Thursday starts next Monday, then counts. */
export const firstDay = (repeat: RepeatRule, startDate: string) =>
  nextOccurrence({repeat: repeat.unit === 'month' && repeat.every === 12 ? repeat : {...repeat, every: 1}, startDate}, startDate);

const whole = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
/** Anything left out is taken from the day the event starts on: {unit: 'week'} is every week on that weekday. */
export function repeatInput(value: unknown, startDate: string): RepeatRule | null {
  if (value === undefined || value === null) return null;
  const raw = value as Record<string, unknown>, bad = () => new WorkspaceError('반복을 확인해 주세요.');
  if (typeof value !== 'object' || Array.isArray(value)) throw bad();
  if (raw.unit === 'none') return null;
  const until = raw.until === undefined || raw.until === null || raw.until === '' ? null : isoDate(raw.until, '반복이 끝나는 날짜');
  if (until && until < startDate) throw new WorkspaceError('반복이 끝나는 날이 시작보다 앞서 있어요.');
  const every = raw.every ?? 1;
  if (raw.unit === 'week') {
    const days = raw.days ?? [weekdayOf(startDate)];
    if (!whole(every, 1, 12) || !Array.isArray(days) || !days.length || days.some(day => !whole(day, 0, 6))) throw bad();
    return {unit: 'week', every: every as number, days: [...new Set(days as number[])].sort((a, b) => a - b), until};
  }
  if (raw.unit !== 'month' && raw.unit !== 'year') throw bad();
  const months = raw.unit === 'year' ? 12 : every;
  if (!whole(months, 1, 12)) throw bad();
  if (raw.nth !== undefined && raw.nth !== null) {
    const weekday = raw.weekday ?? weekdayOf(startDate);
    if (!(whole(raw.nth, 1, 4) || raw.nth === -1) || !whole(weekday, 0, 6)) throw bad();
    return {unit: 'month', every: months as number, nth: raw.nth as number, weekday: weekday as number, until};
  }
  const day = raw.day ?? dom(startDate);
  if (!whole(day, 1, 31)) throw bad();
  return {unit: 'month', every: months as number, day: day as number, until};
}
/** The same rule after its event was moved to another date: "매주 화" moved to a Wednesday is "매주 수". */
export function moveRule(rule: RepeatRule, from: string, to: string): RepeatRule {
  const delta = daysBetween(from, to);
  if (!delta) return rule;
  if (rule.unit === 'week') return {...rule, days: [...new Set(rule.days.map(day => ((day + delta) % 7 + 7) % 7))].sort((a, b) => a - b)};
  if ('day' in rule) return {...rule, day: dom(to)};
  return {...rule, nth: rule.nth === -1 && isLastWeek(to) ? -1 : nthOf(to), weekday: weekdayOf(to)};
}

/** "매주 화·목", "격주 월", "매달 둘째 화요일", "매년 5월 15일". */
export function repeatText(rule: RepeatRule, startDate: string, withEnd = true): string {
  const end = withEnd && rule.until ? `, ${Number(rule.until.slice(0, 4))}년 ${Number(rule.until.slice(5, 7))}월 ${dom(rule.until)}일까지` : '';
  if (rule.unit === 'week') {
    // Monday first, as a school week reads.
    const days = [...rule.days].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(day => DAY_NAMES[day]);
    if (rule.every === 1 && days.length === 7) return `매일${end}`;
    return `${rule.every === 1 ? '매주' : rule.every === 2 ? '격주' : `${rule.every}주마다`} ${days.join('·')}${end}`;
  }
  const month = Number(startDate.slice(5, 7)), every = rule.every === 1 ? '매달' : rule.every === 12 ? `매년 ${month}월` : `${rule.every}달마다`;
  return `${every} ${'day' in rule ? rule.day === 31 ? '마지막 날' : `${rule.day}일` : `${NTH[String(rule.nth)]} ${DAY_NAMES[rule.weekday]}요일`}${end}`;
}

// ---- One occurrence of a stored event ----
const OCCURRENCE = /^([A-Za-z0-9_-]{1,64})@(\d{4}-\d{2}-\d{2})$/;
/** Every day of a series is addressed as "{event id}@{its date}"; a plain id is the event itself. */
export const occurrenceId = (id: string, date: string) => `${id}@${date}`;
export function splitOccurrence(value: string): {id: string; date: string | null} {
  const match = OCCURRENCE.exec(value);
  return match ? {id: match[1], date: match[2]} : {id: value, date: null};
}
export function shiftTimes(event: {start: string; end: string}, days: number) {
  const move = (value: string) => new Date(Date.parse(value) + days * DAY_MS).toISOString();
  return {start: move(event.start), end: move(event.end)};
}
export const REPEAT_SCOPES = ['this', 'after', 'all'] as const;
export type RepeatScope = typeof REPEAT_SCOPES[number];
export const REPEAT_SCOPE_LABELS: Record<RepeatScope, string> = {this: '이 날만', after: '이 날부터 모두', all: '전체'};

// ---- ICS RRULE ----
const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** The rule of an imported event, or null when it says something our rules cannot (then only the first one is taken). */
export function ruleFromIcs(text: string, start: string, allDay: boolean): RepeatRule | null {
  const parts = Object.fromEntries(text.toUpperCase().split(';').filter(Boolean).map(part => part.split('=') as [string, string]));
  if (Object.keys(parts).some(key => !['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'UNTIL', 'COUNT', 'WKST'].includes(key))) return null;
  const startDate = allDay ? start : seoulDate(start), every = Number(parts.INTERVAL ?? 1), byDay = parts.BYDAY?.split(',') ?? [], day = dom(startDate);
  let rule: Record<string, unknown>;
  if (parts.FREQ === 'DAILY' || parts.FREQ === 'WEEKLY') {
    if (parts.BYMONTHDAY || parts.BYMONTH || parts.BYSETPOS || (parts.FREQ === 'DAILY' && every !== 1)) return null;
    const days = byDay.length ? byDay.map(name => ICS_DAYS.indexOf(name)) : parts.FREQ === 'DAILY' ? [0, 1, 2, 3, 4, 5, 6] : [weekdayOf(startDate)];
    rule = {unit: 'week', every, days};
  } else if (parts.FREQ === 'MONTHLY' || parts.FREQ === 'YEARLY') {
    const yearly = parts.FREQ === 'YEARLY';
    if ((yearly && every !== 1) || (parts.BYMONTH && (!yearly || Number(parts.BYMONTH) !== Number(startDate.slice(5, 7)))) || byDay.length > 1) return null;
    if (byDay.length) {
      const match = /^([+-]?\d)?([A-Z]{2})$/.exec(byDay[0]), nth = Number(match?.[1] ?? parts.BYSETPOS);
      if (!match || parts.BYMONTHDAY) return null;
      rule = {unit: 'month', every: yearly ? 12 : every, nth, weekday: ICS_DAYS.indexOf(match[2])};
    } else {
      // Other calendars leave out months without a 29th to 31st; ours would use the last day, so those are not taken as a rule.
      const on = Number(parts.BYMONTHDAY ?? day);
      if (parts.BYSETPOS || !(on === -1 || (on >= 1 && on <= 28))) return null;
      rule = {unit: 'month', every: yearly ? 12 : every, day: on === -1 ? 31 : on};
    }
  } else return null;
  try {
    const result = repeatInput(rule, startDate)!;
    if (!occursOn({repeat: result, startDate}, startDate)) return null;
    if (parts.UNTIL) {
      const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(parts.UNTIL);
      if (!match) return null;
      const written = `${match[1]}-${match[2]}-${match[3]}`;
      if (match[4] && !allDay) {
        const ms = Date.parse(`${written}T${match[4]}:${match[5]}:${match[6]}Z`) - (match[7] ? 0 : 9 * 3_600_000), last = seoulDate(ms);
        // The end is an instant: an occurrence later that day is already past it.
        result.until = Date.parse(shiftTimes({start, end: start}, daysBetween(startDate, last)).start) > ms ? addDays(last, -1) : last;
      } else result.until = written;
      if (result.until < startDate) return null;
    } else if (parts.COUNT) {
      const count = Number(parts.COUNT);
      if (!whole(count, 1, 1000)) return null;
      let last = startDate;
      for (let i = 1; i < count; i++) {const next = nextOccurrence({repeat: result, startDate}, addDays(last, 1)); if (!next) break; last = next;}
      result.until = last;
    }
    return result;
  } catch {return null;}
}
