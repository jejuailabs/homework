/**
 * Writes what one ourclass document contributes to Berry's pseudonymous map (public.ontology_nodes / ontology_edges).
 * Rows carry src = document path, so a rewrite replaces exactly that document's rows and a delete removes them.
 * A teacher's decision (source_type 'teacher') and a rejected link are never overwritten or removed here.
 * Only teachers who use Berry (public.users) get a map; the nightly rebuild picks up teachers who connect later.
 */
import {alias, ruleFor} from './ontology.mjs';
import {applyWorks, sweepWorks} from './works.mjs';

/** Lookups against the mirrored originals (ourclass.docs). Cached for one run; pass fresh() per real-time event. */
export function lookups(sql) {
  const cache = new Map();
  const memo = (k, load) => {if (!cache.has(k)) cache.set(k, load()); return cache.get(k);};
  const doc = path => memo(`doc:${path}`, async () => (await sql`select data from ourclass.docs where path = ${path}`)[0]?.data ?? null);
  const roster = classId => memo(`roster:${classId}`, async () => (await sql`select id, (data->>'number')::int as number from ourclass.docs where collection = 'students' and parent = ${'classes/' + classId}`).map(row => ({id: row.id, number: row.number})));
  return {
    doc,
    roster,
    // For leaving names out of the map; full names, and given names of two letters or more.
    names: classId => memo(`names:${classId}`, async () => (await sql`select data->>'name' as name from ourclass.docs where collection = 'students' and parent = ${'classes/' + classId}`)
      .flatMap(row => {const name = String(row.name ?? '').replace(/\s/g, ''); return [name, /^[가-힣]{3,4}$/.test(name) ? name.slice(1) : ''];}).filter(name => name.length > 1)),
    // Every child of the teacher's classes with the number that stands for the name.
    children: uid => memo(`children:${uid}`, async () => sql`select s.data->>'name' as name, (s.data->>'number')::int as number from ourclass.docs s
      where s.collection = 'students' and s.parent in (select c.path from ourclass.docs c where c.collection = 'classes' and c.parent = '' and c.data->>'ownerUid' = ${uid})`),
    async classOwner(classId) {return classId ? (await doc(`classes/${classId}`))?.ownerUid ?? null : null;},
    async studentNumber(classId, studentId) {
      if (!classId || !studentId) return null;
      const number = (await doc(`classes/${classId}/students/${studentId}`))?.number;
      return Number.isInteger(number) ? number : null;
    },
    async studentAnywhere(studentId) {
      return memo(`any:${studentId}`, async () => {
        const [row] = await sql`select parent, (data->>'number')::int as number from ourclass.docs where collection = 'students' and id = ${studentId} limit 1`;
        return row && Number.isInteger(row.number) ? {classId: row.parent.split('/')[1], number: row.number} : null;
      });
    },
    async assignment(id) {return doc(`assignments/${id}`);},
    submittedStudents: assignmentId => memo(`subs:${assignmentId}`, async () => new Set((await sql`select data->>'studentId' as sid from ourclass.docs where collection = 'submissions' and data @> ${sql.json({assignmentId})}`).map(row => row.sid))),
  };
}

let berryUsers = {at: 0, set: new Set()};
async function isBerryUser(sql, uid) {
  if (Date.now() - berryUsers.at > 60_000) berryUsers = {at: Date.now(), set: new Set((await sql`select uid from public.users`).map(row => row.uid))};
  return berryUsers.set.has(uid);
}
export const resetBerryUsers = () => {berryUsers = {at: 0, set: new Set()};};

/** Every edge endpoint must be a node of the same result (rules always add a stub); anything else is dropped, not guessed. */
export function checkGraph(result) {
  const ids = new Set(result.nodes.map(node => node.id));
  return {...result, edges: result.edges.filter(edge => ids.has(edge.from_node) && ids.has(edge.to_node))};
}

/** Titles a teacher typed; everything else on the map is a fixed word, a date, a subject or a published book. */
const TYPED = new Set(['assignment', 'exhibition', 'board', 'quiz', 'review', 'point_goal', 'card_set', 'canvas', 'poll', 'neighborhood', 'event', 'lesson', 'work_item', 'official_doc', 'note', 'guestbook', 'voice', 'attachment']);
const COMPOUND = new Set(['남궁', '황보', '제갈', '사공', '선우', '서문', '독고', '동방', '어금', '망절', '소봉']);
/** Children's names in a title become "학생 NN", by the same rule as Berry's own tools (src/modules/berry-connector/policy.ts maskNames). */
export function masker(children) {
  const byName = new Map(), add = (name, number) => {if (name.length > 1) byName.set(name, (byName.get(name) ?? new Set()).add(number));};
  for (const child of children) {const name = String(child.name ?? '').trim(); add(name, child.number); add(/^[가-힣]{3,4}$/.test(name) ? name.slice(name.length === 4 && COMPOUND.has(name.slice(0, 2)) ? 2 : 1) : '', child.number);}
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  return text => names.reduce((out, name) => {const numbers = [...byName.get(name)]; return out.split(name).join(numbers.length === 1 && Number.isInteger(numbers[0]) ? alias(numbers[0]) : '학생');}, text);
}

const NODE = 'uid text, id text, node_type text, label_masked text, summary text, source_ref text, metadata jsonb, src text';
const EDGE = 'uid text, from_node text, relation text, to_node text, weight real, confidence real, status text, evidence text, metadata jsonb, src text';
/** Works out what each document contributes, in order, and writes all of it in one transaction with a fixed number of statements. */
async function writeMap(sql, docs, look) {
  const outcomes = [], paths = [], keep = [], nodes = new Map(), edges = new Map(), clear = [], strange = new Map();
  for (const {path, data} of docs) {
    const {collection, rule, parts, unmapped} = ruleFor(path);
    if (unmapped) {const seen = strange.get(collection); strange.set(collection, {collection, path: seen?.path ?? path, times: (seen?.times ?? 0) + 1}); outcomes.push('unmapped'); continue;}
    if (!rule) {outcomes.push('not-on-map'); continue;}
    paths.push(path);
    const raw = data ? await rule({path, parts, data, look}) : null;
    const result = raw && raw.uid && await isBerryUser(sql, raw.uid) ? checkGraph(raw) : null;
    if (!result) {outcomes.push(raw ? 'not-berry-user' : 'nothing'); continue;}
    const {uid} = result, mask = masker(await look.children(uid)), own = new Map();
    for (const node of result.nodes) {const prev = own.get(node.id); if (!prev || (prev.stub && !node.stub)) own.set(node.id, node);}
    for (const node of own.values()) {
      const at = uid + '\n' + node.id, before = nodes.get(at);
      if (!node.stub) keep.push({src: path, id: node.id});
      if (node.stub && before) continue;
      const label = TYPED.has(node.node_type) ? mask(node.label_masked).slice(0, 120) : node.label_masked, full = !node.stub && before && !before.stub ? before : null;
      nodes.set(at, {...node, uid, src: node.stub ? null : path, label_masked: label, source_ref: node.source_ref ?? full?.source_ref ?? null, metadata: {...full?.metadata, ...node.metadata}});
    }
    const link = (from, relation, to) => [uid, from, relation, to].join('\n');
    for (const gone of result.clear ?? []) {edges.delete(link(gone.from_node, gone.relation, gone.to_node)); clear.push({uid, ...gone});}
    for (const edge of result.edges) edges.set(link(edge.from_node, edge.relation, edge.to_node), {...edge, uid, src: path});
    outcomes.push(`mapped:${own.size}/${result.edges.length}`);
  }
  if (!paths.length && !strange.size) return outcomes;
  const all = [...nodes.values()].sort((a, b) => a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : a.id < b.id ? -1 : 1), json = JSON.stringify;
  await sql.begin(async tx => {
    if (strange.size) await tx.unsafe(`insert into ourclass.unmapped as u (collection, sample_path, count) select r.collection, r.path, r.times from jsonb_to_recordset($1::text::jsonb) as r(collection text, path text, times int)
      on conflict (collection) do update set last_seen = now(), count = u.count + excluded.count`, [json([...strange.values()])]);
    if (!paths.length) return;
    // Old rows of these documents that they no longer produce.
    await tx.unsafe(`delete from public.ontology_edges where src in (select jsonb_array_elements_text($1::text::jsonb)) and source_type = 'rule' and status <> 'rejected'`, [json(paths)]);
    await tx.unsafe(`delete from public.ontology_nodes n where n.src in (select jsonb_array_elements_text($1::text::jsonb))
      and not exists (select 1 from jsonb_to_recordset($2::text::jsonb) as k(src text, id text) where k.src = n.src and k.id = n.id)`, [json(paths), json(keep)]);
    if (all.length) await tx.unsafe(`insert into public.ontology_nodes (uid, id, node_type, label_masked, summary, source_ref, metadata)
      select uid, id, node_type, label_masked, summary, source_ref, metadata from jsonb_to_recordset($1::text::jsonb) as r(${NODE}) on conflict (uid, id) do nothing`, [json(all.filter(node => node.stub))]);
    if (all.length) await tx.unsafe(`insert into public.ontology_nodes (uid, id, node_type, label_masked, summary, source_ref, metadata, src)
      select uid, id, node_type, label_masked, summary, source_ref, metadata, src from jsonb_to_recordset($1::text::jsonb) as r(${NODE})
      on conflict (uid, id) do update set node_type = excluded.node_type, label_masked = excluded.label_masked, summary = excluded.summary,
        source_ref = coalesce(excluded.source_ref, ontology_nodes.source_ref), metadata = ontology_nodes.metadata || excluded.metadata, src = excluded.src, updated_at = now()`, [json(all.filter(node => !node.stub))]);
    if (clear.length) await tx.unsafe(`delete from public.ontology_edges e using jsonb_to_recordset($1::text::jsonb) as r(uid text, from_node text, relation text, to_node text)
      where e.uid = r.uid and e.from_node = r.from_node and e.relation = r.relation and e.to_node = r.to_node and e.source_type = 'rule' and e.status <> 'rejected'`, [json(clear)]);
    if (edges.size) await tx.unsafe(`insert into public.ontology_edges (uid, from_node, relation, to_node, weight, source_type, confidence, status, evidence, metadata, src)
      select uid, from_node, relation, to_node, weight, 'rule', confidence, status, evidence, metadata, src from jsonb_to_recordset($1::text::jsonb) as r(${EDGE})
      on conflict (uid, from_node, relation, to_node) do update set weight = excluded.weight, evidence = excluded.evidence, metadata = excluded.metadata, src = excluded.src, updated_at = now()
      where ontology_edges.source_type <> 'teacher' and ontology_edges.status <> 'rejected'`, [json([...edges.values()])]);
  });
  return outcomes;
}

/** docs = [{path, data}] with mirrored Firestore data (JSON form), or null when the document was deleted. Returns a short outcome for each. */
export async function applyMany(sql, docs, look = lookups(sql)) {
  // Two writers touching the same nodes can lock each other out; the database then stops one, which simply goes again.
  for (let turn = 0; ; turn++) try {return await writeMap(sql, docs, look);} catch (error) {if (error?.code !== '40P01' || turn > 2) throw error;}
}
export const applyOntology = async (sql, path, data, look) => (await applyMany(sql, [{path, data}], look))[0];

/** Rebuilds the whole map from ourclass.docs (first fill, nightly repair, teachers who connected Berry since). */
export async function rebuildAll(sql, {log = () => {}} = {}) {
  resetBerryUsers();
  const look = lookups(sql), counts = {};
  let last = '', done = 0;
  for (;;) {
    const page = await sql`select path, data from ourclass.docs where path > ${last} order by path limit 500`;
    if (!page.length) break;
    for (const outcome of await applyMany(sql, page, look)) {const kind = outcome.split(':')[0]; counts[kind] = (counts[kind] ?? 0) + 1;}
    counts.works = (counts.works ?? 0) + await applyWorks(sql, page.map(row => row.path));
    last = page[page.length - 1].path; done += page.length;
    log(`${done} docs`);
  }
  await sweepWorks(sql);
  // Map rows whose source document no longer exists.
  const [{edges}] = await sql`with gone as (delete from public.ontology_edges e where e.src is not null and e.source_type = 'rule' and e.status <> 'rejected'
    and not exists (select 1 from ourclass.docs d where d.path = e.src) returning 1) select count(*)::int as edges from gone`;
  const [{nodes}] = await sql`with gone as (delete from public.ontology_nodes n where n.src is not null and not exists (select 1 from ourclass.docs d where d.path = n.src) returning 1)
    select count(*)::int as nodes from gone`;
  const unmapped = await sql`select collection, count from ourclass.unmapped order by count desc`;
  return {docs: done, outcomes: counts, removed: {edges, nodes}, unmapped: unmapped.map(row => `${row.collection}:${row.count}`)};
}
