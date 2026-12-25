/**
 * Past conversations in the Berry panel. The brain keeps every message (sealed, 400 days); nothing is copied or
 * backed up here. A Berry day runs from 01:00 to 01:00 Seoul time: opening the panel again within it shows the same
 * conversation, on any device; after 01:00 the panel starts fresh and yesterday's talk is in the past list.
 */
export type PastTurn = {role: 'user' | 'assistant'; text: string; files?: {id: string; name: string}[]};
export const DAY_STARTS_AT_HOUR = 1, HISTORY_LIMIT = 50, HISTORY_MESSAGES = 200;

/** Seoul date of the Berry day a moment belongs to. */
export const berryDay = (at: number) => new Date(at + (9 - DAY_STARTS_AT_HOUR) * 3_600_000).toISOString().slice(0, 10);

type Data = Record<string, unknown>;
const rows = (value: unknown): Data[] => Array.isArray(value) ? value.filter((row): row is Data => !!row && typeof row === 'object') : [];

/** The teacher's latest conversation of this Berry day (web or phone); scheduled routines are not talks. */
export function todayConversation(value: unknown, now: number): string | null {
  const latest = rows(value).filter(row => row.surface !== 'routine' && typeof row.id === 'string')
    .map(row => ({id: row.id as string, at: Date.parse(String(row.last_message_at))}))
    .filter(row => Number.isFinite(row.at)).sort((a, b) => b.at - a.at)[0];
  return latest && berryDay(latest.at) === berryDay(now) ? latest.id : null;
}

export type PastConversation = {id: string; day: string; title: string; turns: number};
export function pastConversations(value: unknown): PastConversation[] {
  return rows(value).filter(row => !row.routine && typeof row.conversation_id === 'string' && typeof row.day === 'string')
    .map(row => ({id: row.conversation_id as string, day: row.day as string, title: withoutFiles(String(row.title ?? '')).text || '첨부한 파일 이야기', turns: Number(row.turns) || 0}));
}

const FILE = /\[첨부: (.+?) · ([A-Za-z0-9_-]+)\]/g;
/** The stored message ends with a marker per attached file; the panel shows those as file links again. */
export function withoutFiles(text: string) {
  const files = [...text.matchAll(FILE)].map(match => ({id: match[2], name: match[1]}));
  // Titles are cut at 40 characters, so a marker may be missing its end.
  return {text: text.replace(FILE, '').replace(/\[첨부: [^\]]*$/, '').trim(), files};
}
export function pastTurns(value: unknown): PastTurn[] {
  return rows(value).flatMap(row => {
    if ((row.role !== 'user' && row.role !== 'assistant') || typeof row.text !== 'string') return [];
    const {text, files} = row.role === 'user' ? withoutFiles(row.text) : {text: row.text.trim(), files: []};
    return text || files.length ? [{role: row.role, text, ...(files.length ? {files} : {})} as PastTurn] : [];
  });
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** "오늘", "어제", "12월 23일 (수)": a heading in the past list. */
export function dayLabel(day: string, now: number) {
  const at = Date.parse(`${day}T00:00:00Z`), today = Date.parse(`${new Date(now + 9 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(at)) return day;
  if (at === today) return '오늘';
  if (at === today - 86_400_000) return '어제';
  const date = new Date(at);
  return `${date.getUTCFullYear() === new Date(today).getUTCFullYear() ? '' : `${date.getUTCFullYear()}년 `}${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일 (${WEEKDAYS[date.getUTCDay()]})`;
}
