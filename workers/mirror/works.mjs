/**
 * Fills the works layer (migrations/001_works.sql) from ourclass.docs. Rows are made from the stored copy, never from the
 * event, and remember which version they came from (`seen`), so the finder can tell when a row is missing or behind.
 */
import {autoTags, effectiveTags} from './topic-tags.mjs';

const text = (value, n = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const iso = value => typeof value === 'string' ? value : value?.$ts ?? '';
/** The day in Seoul, as src/lib/exhibition-metadata.ts artworkToday. */
const seoulDay = value => {const time = Date.parse(iso(value)); return Number.isFinite(time) ? new Date(time + 9 * 3_600_000).toISOString().slice(0, 10) : '';};
const plain = data => ({...data, createdAt: iso(data.createdAt)});

/** Which documents the layer is made from: 'topic', 'work' or ''. */
export function layerOf(path) {
  const parts = path.split('/');
  if (parts.length === 2 && (parts[0] === 'exhibitions' || parts[0] === 'assignments')) return 'topic';
  if (parts.length === 2 && parts[0] === 'classBookAdded') return 'work';
  return parts.length === 4 && parts[0] === 'exhibitions' && parts[2] === 'artworks' ? 'work' : '';
}
export function topicRow(path, data, seen = null) {
  const [collection, id] = path.split('/'), room = collection === 'exhibitions';
  return {id: `${room ? 'exhibition' : 'assignment'}:${id}`, kind: room ? 'exhibition' : 'assignment', uid: String(data.ownerUid || ''), class_id: String(data.classId || ''), title: text(data.title) || (room ? '전시' : '숙제'),
    tags: room ? effectiveTags(plain(data)) : autoTags(plain(data)), status: String(data.status ?? ''), src: path, seen};
}
export function workRow(path, data, seen = null) {
  const parts = path.split('/'), base = {room_id: '', assignment_id: '', student_id: String(data.studentId || ''), uid: '', class_id: '', batch_id: '', tags: [], src: path, seen};
  if (parts[0] === 'classBookAdded') return {...base, id: 'add:' + parts[1], made: 'added', uid: String(data.ownerUid || ''), class_id: String(data.classId || ''), batch_id: String(data.topicId || ''), title: text(data.title) || '추가한 사진',
    tags: autoTags({title: data.title}), kind: 'photo', has_text: false, has_sound: false, on_date: String(data.date || ''), ready: data.status === 'ready' && !!data.displayPath};
  const assignment = String(data.source?.assignmentId || '');
  return {...base, id: `${parts[1]}:${parts[3]}`, made: assignment ? 'homework' : 'exhibition', room_id: parts[1], assignment_id: assignment, title: text(data.title) || '제목 없는 작품',
    kind: data.mediaType === 'video' || data.videoPath ? 'video' : 'photo', has_text: !!String(data.description || '').trim(), has_sound: !!data.audioPath,
    on_date: typeof data.artworkDate === 'string' && data.artworkDate ? data.artworkDate : seoulDay(data.createdAt), ready: data.status === 'approved' && !!data.displayPath};
}

const TOPIC = ['id', 'kind', 'uid', 'class_id', 'title', 'tags', 'status', 'src', 'seen'];
const WORK = ['id', 'made', 'room_id', 'assignment_id', 'student_id', 'uid', 'class_id', 'batch_id', 'title', 'tags', 'kind', 'has_text', 'has_sound', 'on_date', 'ready', 'src', 'seen'];
/** One statement for any number of rows. An older version never replaces a newer one. */
async function put(sql, table, columns, rows) {
  if (!rows.length) return;
  const types = {tags: 'jsonb', has_text: 'boolean', has_sound: 'boolean', ready: 'boolean'};
  const list = columns.map(c => c === 'tags' ? `array(select jsonb_array_elements_text(r.tags))` : `r.${c}`).join(', ');
  await sql.unsafe(`insert into ourclass.${table} as t (${columns.join(', ')})
    select ${list} from jsonb_to_recordset($1::text::jsonb) as r(${columns.map(c => `${c} ${types[c] ?? 'text'}`).join(', ')})
    on conflict (id) do update set ${columns.filter(c => c !== 'id').map(c => `${c} = excluded.${c}`).join(', ')}, updated_at = now()
    where t.seen is null or excluded.seen is null or excluded.seen >= t.seen`, [JSON.stringify(rows)]);
}
/** Brings the rows of these documents up to date; a document that is gone takes its row with it. Returns how many were layer documents. */
export async function applyWorks(sql, paths) {
  const mine = paths.filter(layerOf);
  if (!mine.length) return 0;
  const docs = await sql.unsafe('select path, data, fs_update from ourclass.docs where path in (select jsonb_array_elements_text($1::text::jsonb))', [JSON.stringify(mine)]);
  const topics = [], works = [], kept = new Set();
  for (const {path, data, fs_update: seen} of docs) {
    const topic = layerOf(path) === 'topic', row = topic ? topicRow(path, data, seen) : workRow(path, data, seen);
    (topic ? topics : works).push(row); kept.add(path);
  }
  await put(sql, 'ontology_topics', TOPIC, topics);
  await put(sql, 'ontology_works', WORK, works);
  const gone = mine.filter(path => !kept.has(path));
  if (gone.length) for (const table of ['ontology_topics', 'ontology_works']) await sql.unsafe(`delete from ourclass.${table} where src in (select jsonb_array_elements_text($1::text::jsonb))`, [JSON.stringify(gone)]);
  return mine.length;
}
/** Nightly: rows whose document disappeared without an event of its own. */
export async function sweepWorks(sql) {
  for (const table of ['ontology_topics', 'ontology_works']) await sql.unsafe(`delete from ourclass.${table} t where not exists (select 1 from ourclass.docs d where d.path = t.src)`);
}
