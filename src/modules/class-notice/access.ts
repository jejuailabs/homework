import 'server-only';
import {db} from '@/lib/server/admin';
import {noticeAccess, noticeAllowed, type NoticeAccess} from './policy';

/** 누구에게 열려 있나: featureAccess/classNotice(없으면 관리자만). CLASS_NOTICE_DISABLED=true면 모두 닫힌다. */
let cached: {at: number; value: NoticeAccess} | undefined;
async function access() {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const value = noticeAccess((await db().doc('featureAccess/classNotice').get()).data());
  cached = {at: Date.now(), value};
  return value;
}
export const noticeOpenFor = async (uid: string, role: string) => noticeAllowed(await access(), uid, role, process.env.CLASS_NOTICE_DISABLED);

const roles = new Map<string, {at: number; role: string}>();
/** 학생·학부모 쪽에서 쓰는 관문: 그 학급 선생님에게 알림장이 열려 있을 때만 보인다. */
export async function noticeOpenForOwner(ownerUid: string) {
  let known = roles.get(ownerUid);
  if (!known || Date.now() - known.at > 60_000) {
    const role = (await db().doc(`platformRoles/${ownerUid}`).get()).data()?.role;
    known = {at: Date.now(), role: role === 'admin' || role === 'superadmin' ? role : 'teacher'};
    roles.set(ownerUid, known);
  }
  return noticeOpenFor(ownerUid, known.role);
}
