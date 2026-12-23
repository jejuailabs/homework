/**
 * 돌담 너머 미술관의 서랍장: one school year is twelve month drawers, and a drawer is one walkable 월 전시관.
 * The conditions are the archive's own ArchiveFilter (exhibition-tags), so the drawer screen, the archive menu,
 * Berry's search_exhibitions and later the class-book picker always find the same rooms.
 */
import {HALL_KINDS, HALL_TEXT, hallOf, isHallId, isHallKind, type HallKind} from './exhibition-halls';
import {archiveMonth, filterArchive, normalizeTags, type ArchiveFilter, type ArchiveRow, type ArchiveSource} from './exhibition-tags';

export type HallSort = 'new' | 'old' | 'title' | 'works';
export type HallView = 'drawers' | 'courtyard' | 'corridor' | 'list';
export type HallQuery = ArchiveFilter & {sort?: HallSort; view?: HallView; month?: string};
export type MonthDrawer = {month: string; label: string; total: number; homework: number; direct: number};

/** Most rooms one walkable month shows at once; a fuller month continues in the next section (구역). */
export const MONTH_SECTION = 50;
export const HALL_SORTS: Record<HallSort, string> = {new: '최신순', old: '오래된순', title: '가나다순', works: '작품 많은순'};
const VIEWS: HallView[] = ['drawers', 'courtyard', 'corridor', 'list'];

/** The Korean school year starts in March: January and February belong to the year before. */
export function schoolYear(month: string) {
  const [year, number] = month.split('-').map(Number);
  return number >= 3 ? year : year - 1;
}
/** March to February of one school year as "2026-03" … "2027-02". */
export const schoolMonths = (year: number) => Array.from({length: 12}, (_, i) => {const n = i + 3; return n <= 12 ? `${year}-${String(n).padStart(2, '0')}` : `${year + 1}-${String(n - 12).padStart(2, '0')}`;});
/** Years that hold rooms, newest first. */
export const schoolYears = (rows: ArchiveRow[]) => [...new Set(rows.map(row => archiveMonth(row.createdAt)).filter(Boolean).map(schoolYear))].sort((a, b) => b - a);

/** The twelve drawers of a school year with how many rooms each holds, homework and direct counted apart. */
export function monthDrawers(rows: ArchiveRow[], year: number): MonthDrawer[] {
  const months = schoolMonths(year), found = new Map(months.map(month => [month, {homework: 0, direct: 0}]));
  for (const row of rows) {const slot = found.get(archiveMonth(row.createdAt)); if (slot) slot[row.source]++;}
  return months.map(month => {const {homework, direct} = found.get(month)!; return {month, label: `${Number(month.slice(5))}월`, total: homework + direct, homework, direct};});
}

export function sortRooms<Row extends ArchiveRow>(rows: Row[], sort: HallSort = 'new') {
  const newest = (a: ArchiveRow, b: ArchiveRow) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
  const order: Record<HallSort, (a: ArchiveRow, b: ArchiveRow) => number> = {
    new: newest, old: (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    title: (a, b) => a.title.localeCompare(b.title, 'ko', {numeric: true}) || newest(a, b), works: (a, b) => b.approvedCount - a.approvedCount || newest(a, b),
  };
  return [...rows].sort(order[sort]);
}
export const findRooms = <Row extends ArchiveRow>(rows: Row[], query: HallQuery) => sortRooms(filterArchive(rows, query), query.sort);
export const roomsOfMonth = <Row extends ArchiveRow>(rows: Row[], month: string) => rows.filter(row => archiveMonth(row.createdAt) === month);
/** Room thumbnails one /covers call may ask for; a full 50-room section fits in one. */
export const COVER_BATCH = 50;
export const coverBatches = (ids: string[], size = COVER_BATCH) => Array.from({length: Math.ceil(ids.length / size)}, (_, i) => ids.slice(i * size, (i + 1) * size));
/** Splits a full month into walkable sections of at most 50 rooms. */
export const monthSections = <Row,>(rows: Row[], size = MONTH_SECTION) => Array.from({length: Math.max(1, Math.ceil(rows.length / size))}, (_, i) => rows.slice(i * size, (i + 1) * size));

/** Same names as the archive address (?q=&tags=&from=&to=&classId=&source=&hall=), so a link from Berry opens this screen too. */
export function readHallQuery(params: URLSearchParams): HallQuery {
  const get = (key: string) => (params.get(key) ?? '').trim(), source = get('source'), sort = get('sort'), view = get('view'), month = get('month');
  return {
    q: get('q'), tags: normalizeTags(get('tags').split(',')), from: get('from'), to: get('to'), classId: get('classId'),
    source: source === 'homework' || source === 'direct' ? source : '',
    sort: sort in HALL_SORTS ? sort as HallSort : 'new', view: VIEWS.includes(view as HallView) ? view as HallView : 'drawers',
    hall: isHallKind(get('hall')) ? hallOf(get('hall') as HallKind) : '',
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : '',
  };
}
export function writeHallQuery(query: HallQuery) {
  const params = new URLSearchParams();
  for (const key of ['q', 'from', 'to', 'classId', 'source', 'hall', 'month'] as const) if (query[key]) params.set(key, query[key]!);
  if (query.tags?.length) params.set('tags', query.tags.join(','));
  if (query.sort && query.sort !== 'new') params.set('sort', query.sort);
  params.set('view', query.view ?? 'drawers');
  return params.toString();
}
/** Which 작품전시 screen an address opens: the drawers on the page itself, a month or list that fills the window, or the hall management page. */
export function hallScreen(params: URLSearchParams): 'drawers' | 'inside' | 'manage' {
  if (params.has('manage')) return 'manage';
  return ['courtyard', 'corridor', 'list'].includes(params.get('view') ?? '') ? 'inside' : 'drawers';
}
/** The 전시관 these rooms stand in with how many each holds, fullest first. */
export const countHalls = (rows: ArchiveRow[]) => HALL_KINDS.filter(isHallId).map(kind => ({kind: kind as HallKind, count: rows.filter(row => hallOf(row.theme) === kind).length})).filter(hall => hall.count).sort((a, b) => b.count - a.count);
export const hasConditions = (query: HallQuery) => !!(query.q || query.tags?.length || query.from || query.to || query.classId || query.source || query.hall);

const SOURCE_WORDS: [ArchiveSource, RegExp][] = [['homework', /숙제(로|에서|로만|만)?(\s*(받은|낸|걷은|연동된|연동|넘어온))?/], ['direct', /(직접|따로)\s*(만든|올린|생성한|연)?/]];
const FILLER = /^(전시실|전시|전시관|작품|작품들|그림들|찾아줘|찾아|보여줘|보여|줘|있는|했던|한|만든|올린|것|거|것만|만|중에|중|에서|들|모두|전부|우리|반|좀|에|이|가|은|는)$/;
/**
 * Reads an everyday sentence ("4월에 숙제로 받은 봄 그림") into the same conditions, on the device and without AI.
 * Longer requests go to Berry, which answers with these very conditions.
 */
export function readQuestion(text: string, today: string, classes: {id: string; name: string}[] = [], tags: string[] = []): ArchiveFilter {
  let rest = ` ${text.normalize('NFC')} `;
  const filter: ArchiveFilter = {q: '', tags: [], from: '', to: '', classId: '', source: ''};
  const take = (pattern: RegExp) => {const hit = rest.match(pattern); if (hit) rest = rest.replace(pattern, ' '); return hit;};
  const year = schoolYear(today.slice(0, 7)), months = schoolMonths(year), monthOf = (n: number) => months.find(month => Number(month.slice(5)) === n)!;
  for (const room of classes) if (rest.replace(/\s/g, '').includes(room.name.replace(/\s/g, ''))) {filter.classId = room.id; rest = rest.replace(new RegExp([...room.name.replace(/\s/g, '')].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')), ' '); break;}
  // Only a hall's own name (or 우주/바다/돌담 + 전시관·테마) means the hall; "바다" alone stays a topic.
  for (const kind of HALL_KINDS.filter(isHallId)) if (take(new RegExp(HALL_TEXT[kind].ko.replace(/ /g, '\\s*')))) {filter.hall = kind; break;}
  if (!filter.hall && take(/돌담\s*(테마|전시관|미술관)/)) filter.hall = 'stone';
  const range = take(/(1[0-2]|[1-9])\s*월?\s*(?:부터|~|-|에서)\s*(1[0-2]|[1-9])\s*월(까지)?/), single = range ? null : take(/(1[0-2]|[1-9])\s*월(달)?(에|의)?/);
  if (range) {filter.from = monthOf(Number(range[1])); filter.to = monthOf(Number(range[2]));}
  else if (single) filter.from = filter.to = monthOf(Number(single[1]));
  else if (take(/이번\s*달(에|의)?/)) filter.from = filter.to = today.slice(0, 7);
  else if (take(/(지난|저번)\s*달(에|의)?/)) {const [y, m] = today.split('-').map(Number); filter.from = filter.to = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;}
  else if (take(/1\s*학기(에|의)?/)) {filter.from = `${year}-03`; filter.to = `${year}-08`;}
  else if (take(/2\s*학기(에|의)?/)) {filter.from = `${year}-09`; filter.to = `${year + 1}-02`;}
  for (const [source, pattern] of SOURCE_WORDS) if (take(pattern)) {filter.source = source; break;}
  const known = new Set(tags), words = rest.split(/[^\p{L}\p{N}#]+/u).filter(word => word && !FILLER.test(word));
  for (const word of words) {
    const bare = word.replace(/^#/, ''), stem = bare.length >= 3 ? bare.replace(/(으로|에서|에|을|를|은|는|이|가|의|와|과)$/, '') : bare;
    // "그림" means artwork in general, not rooms that happen to have the word in their title.
    const tag = known.has('미술') && /^그림(을|이|은|만)?$/.test(bare) ? '미술' : [bare, stem].find(item => known.has(item.toLowerCase()));
    if (tag) filter.tags!.push(tag.toLowerCase()); else filter.q = `${filter.q} ${stem}`.trim();
  }
  filter.tags = normalizeTags(filter.tags);
  return filter;
}
