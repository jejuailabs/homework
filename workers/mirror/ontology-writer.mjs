/**
 * Writes what one ourclass document contributes to Berry's pseudonymous map (public.ontology_nodes / ontology_edges).
 * Rows carry src = document path, so a rewrite replaces exactly that document's rows and a delete removes them.
 * A teacher's decision (source_type 'teacher') and a rejected link are never overwritten or removed here.
 * Only teachers who use Berry (public.users) get a map; the nightly rebuild picks up teachers who connect later.
 */
import {ruleFor} from './ontology.mjs';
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

/** data = mirrored Firestore data (JSON form) or null when the document was deleted. Returns a short outcome for logs/tests. */
export async function applyOntology(sql, path, data, look = lookups(sql)) {
  const {collection, rule, parts, unmapped} = ruleFor(path);
  if (unmapped) {
    await sql`insert into ourclass.unmapped (collection, sample_path) values (${collection}, ${path})
      on conflict (collection) do update set last_seen = now(), count = ourclass.unmapped.count + 1`;
    return 'unmapped';
  }
  if (!rule) return 'not-on-map';
  const raw = data ? await rule({path, parts, data, look}) : null;
  const result = raw && raw.uid && await isBerryUser(sql, raw.uid) ? checkGraph(raw) : null;
  const unique = new Map();
  for (const node of result?.nodes ?? []) {const prev = unique.get(node.id); if (!prev || (prev.stub && !node.stub)) unique.set(node.id, node);}
  const nodes = [...unique.values()];
  await sql.begin(async tx => {
    // Old rows of this document that it no longer produces.
    await tx`delete from public.ontology_edges where src = ${path} and source_type = 'rule' and status <> 'rejected'`;
    const keep = nodes.filter(node => !node.stub).map(node => node.id);
    await tx`delete from public.ontology_nodes where src = ${path} and not (id = any(${keep}))`;
    if (!result) return;
    const {uid} = result;
    for (const node of nodes) {
      if (node.stub) {
        await tx`insert into public.ontology_nodes (uid, id, node_type, label_masked, summary, source_ref, metadata)
          values (${uid}, ${node.id}, ${node.node_type}, ${node.label_masked}, ${node.summary}, ${node.source_ref}, ${tx.json(node.metadata)}) on conflict (uid, id) do nothing`;
      } else {
        await tx`insert into public.ontology_nodes (uid, id, node_type, label_masked, summary, source_ref, metadata, src)
          values (${uid}, ${node.id}, ${node.node_type}, ${node.label_masked}, ${node.summary}, ${node.source_ref}, ${tx.json(node.metadata)}, ${path})
          on conflict (uid, id) do update set node_type = excluded.node_type, label_masked = excluded.label_masked, summary = excluded.summary,
            source_ref = coalesce(excluded.source_ref, ontology_nodes.source_ref), metadata = ontology_nodes.metadata || excluded.metadata, src = excluded.src, updated_at = now()`;
      }
    }
    for (const gone of result.clear ?? []) {
      await tx`delete from public.ontology_edges where uid = ${uid} and from_node = ${gone.from_node} and relation = ${gone.relation} and to_node = ${gone.to_node} and source_type = 'rule' and status <> 'rejected'`;
    }
    for (const edge of result.edges) {
      await tx`insert into public.ontology_edges (uid, from_node, relation, to_node, weight, source_type, confidence, status, evidence, metadata, src)
        values (${uid}, ${edge.from_node}, ${edge.relation}, ${edge.to_node}, ${edge.weight}, 'rule', ${edge.confidence}, ${edge.status}, ${edge.evidence}, ${tx.json(edge.metadata)}, ${path})
        on conflict (uid, from_node, relation, to_node) do update set weight = excluded.weight, evidence = excluded.evidence, metadata = excluded.metadata, src = excluded.src, updated_at = now()
        where ontology_edges.source_type <> 'teacher' and ontology_edges.status <> 'rejected'`;
    }
  });
  return result ? `mapped:${nodes.length}/${result.edges.length}` : raw ? 'not-berry-user' : 'nothing';
}

/** Rebuilds the whole map from ourclass.docs (first fill, nightly repair, teachers who connected Berry since). */
export async function rebuildAll(sql, {log = () => {}} = {}) {
  resetBerryUsers();
  const look = lookups(sql), counts = {};
  let last = '', done = 0;
  for (;;) {
    const page = await sql`select path, data from ourclass.docs where path > ${last} order by path limit 500`;
    if (!page.length) break;
    for (const row of page) {
      const outcome = (await applyOntology(sql, row.path, row.data, look)).split(':')[0];
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    }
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
