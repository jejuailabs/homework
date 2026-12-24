import 'server-only';
import {db} from '@/lib/server/admin';
import {openEnvelope, sealEnvelope, vaultKey} from '@/modules/teacher-notebook/vault';
import {DayError, applyPatch, columnsOf, emptyDay, isEmptyDay, type CheckColumn, type DayPatch, type DayRecord} from './policy';

/**
 * teacherWorkspaces/{uid}/classDays/{classId}_{date}: {classId, date, sealed, updatedAt}. Why a child was away can be health
 * information, so the whole record is sealed with the notebook vault under its own label, bound to teacher, class and date.
 * The check columns are per class on the workspace document (`dayColumns`).
 */
const LABEL = 'class-day', space = (uid: string) => db().doc(`teacherWorkspaces/${uid}`);
const days = (uid: string) => space(uid).collection('classDays');
const aad = (uid: string, classId: string, date: string) => [LABEL, uid, classId, date];
function open(uid: string, data: FirebaseFirestore.DocumentData | undefined): DayRecord {
  if (!data) return emptyDay();
  const text = openEnvelope(vaultKey(LABEL), aad(uid, String(data.classId), String(data.date)), data.sealed);
  // Never treat an unreadable record as an empty one: the next save would wipe it.
  if (text === null) throw new DayError('이 날의 기록을 열지 못했어요. 잠시 후 다시 시도해 주세요.', 503, 'DAY_UNREADABLE');
  return {...emptyDay(), ...JSON.parse(text) as Partial<DayRecord>};
}
export async function readDay(uid: string, classId: string, date: string) {
  return open(uid, (await days(uid).doc(`${classId}_${date}`).get()).data());
}
export async function patchDay(uid: string, classId: string, date: string, patch: DayPatch) {
  const ref = days(uid).doc(`${classId}_${date}`);
  return db().runTransaction(async tx => {
    const next = applyPatch(open(uid, (await tx.get(ref)).data()), patch);
    if (isEmptyDay(next)) tx.delete(ref);
    else tx.set(ref, {classId, date, sealed: sealEnvelope(vaultKey(LABEL), aad(uid, classId, date), JSON.stringify(next)), updatedAt: new Date().toISOString()});
    return next;
  });
}
export async function readColumns(uid: string, classId: string) {return columnsOf((await space(uid).get()).data()?.dayColumns?.[classId]);}
export async function saveColumns(uid: string, classId: string, change: (columns: CheckColumn[]) => CheckColumn[]) {
  return db().runTransaction(async tx => {
    const next = change(columnsOf((await tx.get(space(uid))).data()?.dayColumns?.[classId]));
    tx.set(space(uid), {dayColumns: {[classId]: next}}, {merge: true});
    return next;
  });
}
/** Every kept day, oldest first, for the teacher's own export. */
export async function allDays(uid: string) {
  const [snap, settings] = await Promise.all([days(uid).limit(5000).get(), space(uid).get()]);
  const columns = settings.data()?.dayColumns ?? {};
  return snap.docs.map(doc => {const data = doc.data(); return {classId: String(data.classId), date: String(data.date), record: open(uid, data), columns: columnsOf(columns[data.classId])};})
    .sort((a, b) => a.date.localeCompare(b.date) || a.classId.localeCompare(b.classId));
}
