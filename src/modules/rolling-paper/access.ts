import 'server-only';
import {db} from '@/lib/server/admin';
import {paperAccess, paperAllowed, type PaperAccess} from './policy';

/** 누구에게 열려 있나: featureAccess/rollingPaper(없으면 관리자만). ROLLING_PAPER_DISABLED=true면 모두 닫힌다. */
let cached: {at: number; value: PaperAccess} | undefined;
async function access() {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const value = paperAccess((await db().doc('featureAccess/rollingPaper').get()).data());
  cached = {at: Date.now(), value};
  return value;
}
export const paperOpenFor = async (uid: string, role: string) => paperAllowed(await access(), uid, role, process.env.ROLLING_PAPER_DISABLED);

const roles = new Map<string, {at: number; role: string}>();
/** 학생 쪽 관문: 그 학급 선생님에게 롤링페이퍼가 열려 있을 때만 보인다. */
export async function paperOpenForOwner(ownerUid: string) {
  let known = roles.get(ownerUid);
  if (!known || Date.now() - known.at > 60_000) {
    const role = (await db().doc(`platformRoles/${ownerUid}`).get()).data()?.role;
    known = {at: Date.now(), role: role === 'admin' || role === 'superadmin' ? role : 'teacher'};
    roles.set(ownerUid, known);
  }
  return paperOpenFor(ownerUid, known.role);
}
