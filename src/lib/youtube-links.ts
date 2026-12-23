/** Reference videos on homework: YouTube addresses only, stored as bare 11-character video ids. */
export const ASSIGNMENT_YOUTUBE_LIMIT = 5;
const ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'];
const webUrl = (value: string) => {
  try {const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); return /^https?:$/.test(url.protocol) ? url : null;} catch {return null;}
};

export function youtubeId(value: string): string | null {
  const url = webUrl(value.trim());
  if (!url) return null;
  const host = url.hostname.toLowerCase(), [first, second] = url.pathname.split('/').filter(Boolean);
  const found = host === 'youtu.be' ? first : !HOSTS.includes(host) ? null : ['shorts', 'live', 'embed'].includes(first) ? second : url.searchParams.get('v');
  return found && ID.test(found) ? found : null;
}
export const validYoutubeIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= ASSIGNMENT_YOUTUBE_LIMIT && new Set(value).size === value.length && value.every(item => typeof item === 'string' && ID.test(item));
export const youtubeWatchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;
export const youtubeEmbedUrl = (videoId: string) => `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`;

export type TextPart = {text: string; href?: string};
/** Splits plain text into text and web addresses. Korean right after an address ("…를 보세요") is not part of it. */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(/(?<![A-Za-z0-9@/.])(?:https?:\/\/|www\.|youtu\.be\/|(?:m\.)?youtube\.com\/)[\x21\x23-\x3b\x3d\x3f-\x7e]+/gi)) {
    let raw = match[0];
    while (/[.,!?;:'*]$/.test(raw) || (raw.endsWith(')') && !raw.includes('(')) || (raw.endsWith(']') && !raw.includes('['))) raw = raw.slice(0, -1);
    const url = webUrl(raw);
    if (!url || !url.hostname.includes('.')) continue;
    if (match.index > last) parts.push({text: text.slice(last, match.index)});
    parts.push({text: raw, href: url.href}); last = match.index + raw.length;
  }
  if (last < text.length) parts.push({text: text.slice(last)});
  return parts;
}
/** Videos to play under a homework: the ones the teacher added, then any address written in the description. */
export function homeworkVideoIds(saved: string[] = [], description = ''): string[] {
  const written = linkParts(description).flatMap(part => part.href ? youtubeId(part.href) ?? [] : []);
  return [...new Set([...saved, ...written])].slice(0, ASSIGNMENT_YOUTUBE_LIMIT * 2);
}
