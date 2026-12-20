import 'server-only';
import {createCipheriv, createDecipheriv, createHash, randomBytes} from 'node:crypto';
import {db} from '@/lib/server/admin';
import {derivedServerKey} from '@/lib/server/student-code-vault';
import {shareActive, shareDays} from './policy';

/**
 * 학부모 링크: 학급에 하나. `classNoticeShares/{토큰 해시}`에 기간과 여는 횟수만 둔다.
 * 선생님이 QR을 다시 띄울 수 있어야 하므로 토큰은 서버 열쇠로 잠가 함께 보관한다(평문으로는 어디에도 없다).
 * `classNoticeShareLinks/{classId}`가 지금 링크를 가리키고, 새로 만들면 이전 링크는 같은 거래 안에서 닫힌다.
 */
export const tokenHash = (token: string) => createHash('sha256').update(`class-notice:${token}`).digest('hex');
export const shareRef = (hash: string) => db().doc(`classNoticeShares/${hash}`);
const linkRef = (classId: string) => db().doc(`classNoticeShareLinks/${classId}`);
const key = () => derivedServerKey('class-notice-share');

function seal(token: string, classId: string) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(classId));
  return Buffer.concat([iv, cipher.update(token, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}
function open(sealed: unknown, classId: string): string | null {
  try {
    const bytes = Buffer.from(String(sealed), 'base64url'), decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12), {authTagLength: 16});
    decipher.setAAD(Buffer.from(classId));
    decipher.setAuthTag(bytes.subarray(bytes.length - 16));
    return Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString('utf8');
  } catch {return null;}
}
export type NoticeShare = {path: string; expiresAt: string; createdAt: string; views: number};

export async function currentShare(classId: string, ownerUid: string): Promise<NoticeShare | null> {
  const hash = (await linkRef(classId).get()).data()?.shareId;
  if (typeof hash !== 'string') return null;
  const value = (await shareRef(hash).get()).data();
  if (!value || value.ownerUid !== ownerUid || value.classId !== classId || !shareActive(value)) return null;
  const token = open(value.sealed, classId);
  return token ? {path: `/family/notice/${token}`, expiresAt: value.expiresAt, createdAt: value.createdAt, views: Number(value.views) || 0} : null;
}
export async function createShare(classId: string, ownerUid: string, days: unknown): Promise<NoticeShare> {
  const token = randomBytes(32).toString('base64url'), hash = tokenHash(token), createdAt = new Date().toISOString(), expiresAt = new Date(Date.now() + shareDays(days) * 86_400_000).toISOString();
  await db().runTransaction(async tx => {
    const previous = (await tx.get(linkRef(classId))).data()?.shareId, old = typeof previous === 'string' ? await tx.get(shareRef(previous)) : null;
    if (old?.exists && !old.data()!.revokedAt) tx.update(old.ref, {revokedAt: createdAt});
    tx.create(shareRef(hash), {ownerUid, classId, sealed: seal(token, classId), expiresAt, createdAt, revokedAt: null, views: 0});
    tx.set(linkRef(classId), {ownerUid, classId, shareId: hash, updatedAt: createdAt});
  });
  return {path: `/family/notice/${token}`, expiresAt, createdAt, views: 0};
}
export async function closeShare(classId: string) {
  await db().runTransaction(async tx => {
    const hash = (await tx.get(linkRef(classId))).data()?.shareId;
    if (typeof hash !== 'string') return;
    const share = await tx.get(shareRef(hash));
    if (share.exists && !share.data()!.revokedAt) tx.update(share.ref, {revokedAt: new Date().toISOString()});
    tx.delete(linkRef(classId));
  });
}
