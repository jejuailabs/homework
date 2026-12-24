import type {Sql} from 'postgres';
import {conditionOf} from './policy';
import type {Found, FoundWork, ListedWork, MapState} from './types';

/**
 * Finds works in the ontology's works layer (workers/mirror/migrations/001_works.sql). The database looks at every work of
 * the class; nothing is cut off and nothing is handed to a model to read. What counts as a work is what the class book
 * takes: approved, in an open or closed room this teacher owns, and by a child who is still on the roster.
 */
type Host = {uid: string; classId: string};
type Row = {id: string; topic: string; topic_title: string; room: string; title: string; made: FoundWork['made']; kind: FoundWork['kind']; on_date: string; student_id: string; number: number | null; hit: boolean};

/** A plain word as a pattern. One that starts with a number starts there: "1월" is not in "11월". */
const pattern = (word: string) => (/^\d/.test(word) ? '(^|[^0-9])' : '') + word.replace(/[^\p{L}\p{N}]/gu, '\\$&');

/** Every work of the class ($1 teacher, $2 class) with the words and hashtags it can be found by. */
const MINE = `with rooms as (select id, title, tags from ourclass.ontology_topics where kind = 'exhibition' and uid = $1 and class_id = $2 and status in ('open', 'closed')),
    works as (
      select w.*, r.title as room_title, r.tags as room_tags from ourclass.ontology_works w join rooms r on r.id = 'exhibition:' || w.room_id where w.made <> 'added'
      union all
      select w.*, w.title, '{}'::text[] from ourclass.ontology_works w where w.made = 'added' and w.uid = $1 and w.class_id = $2),
    mine as (
      select w.id, w.title, w.made, w.kind, w.on_date, w.student_id, w.has_text, w.has_sound, w.src, w.room_title as room, s.data->>'name' as child, (s.data->>'number')::int as number,
        case when w.made = 'added' then 'add~' || w.batch_id when w.assignment_id <> '' then w.room_id || '~' || w.assignment_id else w.room_id end as topic,
        coalesce(a.title, w.room_title) as topic_title,
        lower(regexp_replace(normalize(concat_ws(' ', w.title, w.room_title, a.title), NFC), '[[:space:]#]+', '', 'g')) as said,
        w.tags || w.room_tags || coalesce(a.tags, '{}') as tags
      from works w
      left join ourclass.ontology_topics a on w.assignment_id <> '' and a.id = 'assignment:' || w.assignment_id
      left join ourclass.docs s on w.student_id <> '' and s.path = 'classes/' || $2 || '/students/' || w.student_id
      where w.ready and (w.student_id = '' or (s.path is not null and coalesce(s.data->>'disabled', 'false') <> 'true')))`;

export async function findWorks(sql: Sql, host: Host, raw: unknown): Promise<Found> {
  const c = conditionOf(raw);
  // Both halves are read in one statement, so a write in between cannot make them disagree.
  const rows = await sql.unsafe<Row[]>(`${MINE}
    select id, topic, topic_title, room, title, made, kind, on_date, student_id, number,
      not exists (select 1 from jsonb_array_elements_text($3::text::jsonb) q where said !~ q and not exists (select 1 from unnest(tags) t where t ~ q))
      and ($4 = '[]' or exists (select 1 from jsonb_array_elements_text($4::text::jsonb) q where said ~ q or exists (select 1 from unnest(tags) t where t ~ q)))
      and ($5 = '' or made = $5) and ($6 = '' or kind = $6) and ($7 = '' or has_text = ($7 = 'true')) and ($8 = '' or on_date >= $8) and ($9 = '' or on_date <= $9)
      and ($10 = '[]' or (case when student_id = '' then 0 else number end) in (select n::int from jsonb_array_elements_text($10::text::jsonb) n)) as hit
    from mine order by on_date, id`,
    [host.uid, host.classId, JSON.stringify(c.words.map(pattern)), JSON.stringify(c.any.map(pattern)), c.made ?? '', c.kind ?? '', c.hasText === undefined ? '' : String(c.hasText), c.from, c.to, JSON.stringify(c.students)]);
  const works = rows.filter(r => r.hit).map(r => ({key: r.id, topic: r.topic, topicTitle: r.topic_title, room: r.room, title: r.title, made: r.made, kind: r.kind, date: r.on_date, studentId: r.student_id, number: r.number ?? 0}));
  return {works, total: rows.length, map: await mapState(sql, host)};
}

/** The whole class for a list the teacher looks through, with names and hashtags. Not for Berry. */
export async function listWorks(sql: Sql, host: Host): Promise<{works: ListedWork[]; map: MapState}> {
  type Line = Omit<Row, 'hit'> & {has_text: boolean; has_sound: boolean; who: string | null; tags: string[]};
  const rows = await sql.unsafe<Line[]>(`${MINE}
    select m.id, m.topic, m.topic_title, m.room, m.title, m.made, m.kind, m.on_date, m.student_id, m.number, m.has_text, m.has_sound, m.tags, coalesce(m.child, d.data->>'artistName', '') as who
    from mine m left join ourclass.docs d on m.student_id = '' and d.path = m.src order by m.on_date, m.id`, [host.uid, host.classId]);
  return {works: rows.map(r => ({key: r.id, topic: r.topic, topicTitle: r.topic_title, room: r.room, title: r.title, made: r.made, kind: r.kind, date: r.on_date, studentId: r.student_id, number: r.number ?? 0,
    who: r.who ?? '', hasText: r.has_text, hasSound: r.has_sound, tags: [...new Set(r.tags)]})), map: await mapState(sql, host)};
}

/** Holds the map against the originals: every document that should be there, in the version the original has now. */
export async function mapState(sql: Sql, host: Host): Promise<MapState> {
  const [row] = await sql.unsafe<{originals: number; behind: number}[]>(`
    with rooms as (select id, path, fs_update from ourclass.docs where collection = 'exhibitions' and parent = '' and data @> jsonb_build_object('ownerUid', $1::text, 'classId', $2::text)),
    arts as (select path, data, fs_update from ourclass.docs where collection = 'artworks' and parent in (select path from rooms)),
    added as (select path, data, fs_update from ourclass.docs where collection = 'classBookAdded' and parent = '' and data @> jsonb_build_object('ownerUid', $1::text, 'classId', $2::text)),
    tasks as (select path, fs_update from ourclass.docs where path in (select 'assignments/' || (data->'source'->>'assignmentId') from arts where coalesce(data->'source'->>'assignmentId', '') <> '')),
    works as (select * from arts union all select * from added)
    select (select count(*) from works)::int as originals,
      ((select count(*) from works d left join ourclass.ontology_works w on w.src = d.path where w.id is null or w.seen is distinct from d.fs_update)
      + (select count(*) from (select path, fs_update from rooms union all select * from tasks) d left join ourclass.ontology_topics t on t.src = d.path where t.id is null or t.seen is distinct from d.fs_update)
      + (select count(*) from ourclass.ontology_works w where w.room_id in (select id from rooms) and not exists (select 1 from ourclass.docs d where d.path = w.src))
      + (select count(*) from ourclass.ontology_works w where w.made = 'added' and w.uid = $1 and w.class_id = $2 and not exists (select 1 from ourclass.docs d where d.path = w.src)))::int as behind`,
    [host.uid, host.classId]);
  return {complete: row.behind === 0, originals: row.originals, behind: row.behind};
}
