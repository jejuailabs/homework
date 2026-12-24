/**
 * Which documents and files belong to one teacher. Pure: takes every document, returns a plan, deletes nothing.
 *
 * Rules, from strongest to weakest:
 *  1. A document naming another account as its owner is never deleted. If it also points at this teacher's data it goes to `review`.
 *  2. Owned: owner field is the teacher (or one of the teacher's students), it hangs under an owned document, its id is an
 *     owned id, or a link field (classId, assignmentId …) points at an owned document.
 *  3. Anything else that mentions an owned id is listed in `review` for a person to decide.
 */
export const OWNER_FIELDS = ['ownerUid', 'teacherUid', 'owner', 'uid', 'userUid', 'authUid', 'directoryTeacherUid'];
export const LINK_FIELDS = ['classId', 'studentId', 'assignmentId', 'submissionId', 'exhibitionId', 'artworkId', 'boardId', 'canvasId', 'setId', 'folderId', 'distributionId', 'roomId', 'shareId', 'workId'];
/** Kept on purpose: the operator's records, shared content and settings. Mentions there are not even listed for review. */
export const KEEP = new Set(['adminAudit', 'accountDeletionRequests', 'berryReports', 'inquiries', 'runtimeConfig', 'featureAccess', 'berryClients', 'migrations', 'platformRoles', 'activitySummary', 'blogMaterials', 'blogMaterialDownloads']);

const parts = path => path.split('/');
const idOf = path => path.slice(path.lastIndexOf('/') + 1);
const isId = value => typeof value === 'string' && value.length >= 6 && value.length <= 200 && !value.includes('/');
/** "assignment_student" → the ids inside; ids themselves may contain "_" or "-", so every joined run is tried. */
export function idPieces(id) {
  const words = id.split(/[_:.]/), out = new Set([id]);
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j <= Math.min(words.length, i + 6); j++) out.add(words.slice(i, j).join('_'));
  return out;
}
function* strings(value) {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const item of value) yield* strings(item);
  else if (value && typeof value === 'object') {
    if (typeof value.path === 'string' && value.firestore) yield value.path;
    else if (typeof value.toDate !== 'function' && !(value instanceof Uint8Array)) for (const [key, item] of Object.entries(value)) {yield key; yield* strings(item);}
  }
}

export function planDocs(uid, docs) {
  // Students' sign-in ids live on their roster row, so they are learned while classes are walked.
  const accounts = new Set([uid]), ids = new Set([uid]), owned = new Map(), others = new Map();
  const usersByUid = new Set(docs.filter(doc => /^users\/[^/]+$/.test(doc.path)).map(doc => idOf(doc.path)));
  const foreign = data => OWNER_FIELDS.map(key => data[key]).find(value => isId(value) && !accounts.has(value) && usersByUid.has(value));
  let rest = docs.filter(doc => !KEEP.has(parts(doc.path)[0]));
  for (let changed = true; changed;) {
    changed = false;
    const next = [];
    for (const doc of rest) {
      const why = reason(doc);
      if (!why) {next.push(doc); continue;}
      owned.set(doc.path, why); changed = true;
      if (isId(idOf(doc.path)) && idOf(doc.path).length >= 12) ids.add(idOf(doc.path));
      // Only roster rows bring in more accounts; a class can never pull in another teacher.
      if (/^classes\/[^/]+\/students\/[^/]+$/.test(doc.path)) for (const key of ['uid', 'authUid', 'userUid']) if (isId(doc.data[key])) {accounts.add(doc.data[key]); ids.add(doc.data[key]);}
    }
    rest = next;
  }
  function reason({path, data}) {
    const segments = parts(path);
    for (let i = 2; i < segments.length; i += 2) if (owned.has(segments.slice(0, i).join('/'))) return 'under';
    const own = idOf(path);
    if (segments.length > 2 && isUnderForeign(path)) return null;
    // The first id counts too: teacherNotebooks/{uid}/entries/x can exist without a teacherNotebooks/{uid} document.
    if (accounts.has(own) || accounts.has(segments[1])) return 'account';
    if (foreign(data)) return null;
    if (ids.has(segments[1])) return 'id';
    for (const key of OWNER_FIELDS) if (accounts.has(data[key])) return key;
    for (const key of LINK_FIELDS) if (isId(data[key]) && ids.has(data[key])) return key;
    for (const piece of idPieces(own)) if (piece.length >= 12 && ids.has(piece)) return 'id';
    return null;
  }
  function isUnderForeign(path) {
    // A sticker this teacher left inside another teacher's room: that room stays whole, so a person decides.
    const root = parts(path).slice(0, 2).join('/');
    if (!others.has(root)) {const doc = docs.find(item => item.path === root); others.set(root, doc ? !!foreign(doc.data) || (/^users\//.test(root) && !accounts.has(idOf(root))) : false);}
    return others.get(root);
  }
  const review = [];
  for (const doc of rest) {
    const hit = accounts.has(idOf(doc.path)) ? idOf(doc.path) : [...strings(doc.data)].find(text => ids.has(text) || parts(text).some(piece => piece.length >= 12 && ids.has(piece)));
    if (hit) review.push({path: doc.path, mentions: hit});
  }
  return {accounts: [...accounts], ids, owned, review};
}

/** Files whose folder names an owned id, or that an owned document points at. A file a kept document also uses is never deleted. */
export function planFiles(plan, docs, files) {
  const known = new Set(files.map(file => file.path)), mine = new Set(), kept = new Set();
  for (const doc of docs) for (const text of strings(doc.data)) if (known.has(text)) (plan.owned.has(doc.path) ? mine : kept).add(text);
  const out = {remove: [], review: []};
  for (const file of files) {
    const named = parts(file.path).some(part => part.length >= 12 && (plan.ids.has(part) || plan.ids.has(part.replace(/\.[a-z0-9]+$/i, ''))));
    if (!named && !mine.has(file.path)) continue;
    (kept.has(file.path) ? out.review : out.remove).push(file);
  }
  return out;
}
