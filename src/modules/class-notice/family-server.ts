import 'server-only';
import {createHmac} from 'node:crypto';
import {NextResponse} from 'next/server';
import {FieldValue, Timestamp} from 'firebase-admin/firestore';
import {db} from '@/lib/server/admin';
import {ApiError} from '@/lib/server/policy';
import {derivedServerKey} from '@/lib/server/student-code-vault';
import {downloadUrl} from '@/modules/attachments/server';
import {noticeOpenForOwner} from './access';
import {FAMILY_DAYS, addDays, familySees, feedKey, isShareToken, seoulDay, shareActive, sortNotices, type NoticeDoc} from './policy';
import {shareRef, tokenHash} from './share';

/**
 * 로그인 없는 학부모 화면의 서버 쪽. 반 전체에 나간 알림장만 읽기 전용으로 준다.
 * 이름·명단·확인 여부·대상 정보는 읽지도 내보내지도 않는다(run-tests.mjs가 이 파일을 지킨다).
 */
const HEADERS = {'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer'};
const json = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: HEADERS});
// 통신사 한 주소를 여러 집이 함께 쓰므로 전체 한도는 넉넉히, 틀린 링크 한도는 좁게 둔다.
const WINDOW = 600_000, TOTAL = 600, FAILED = 30;
const address = (request: Request) => (request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
let rateKey: Buffer | undefined;
const rateRef = (kind: string, request: Request) => db().doc(`rateLimits/class_notice_${createHmac('sha256', rateKey ??= derivedServerKey('class-notice-rate')).update(`${kind}:${address(request)}:${Math.floor(Date.now() / WINDOW)}`).digest('hex')}`);
const count = (kind: string, request: Request) => rateRef(kind, request).set({count: FieldValue.increment(1), expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000)}, {merge: true});
async function limit(request: Request) {
  const [total, failed] = await db().getAll(rateRef('total', request), rateRef('failed', request));
  if ((total.data()?.count ?? 0) >= TOTAL || (failed.data()?.count ?? 0) >= FAILED) throw new ApiError(429, '잠시 뒤 다시 열어 주세요.', 'RATE_LIMITED');
  await count('total', request);
}
async function refuse(request: Request): Promise<never> {
  await count('failed', request);
  // 틀린 링크, 끝난 링크, 닫은 링크에 같은 답을 준다.
  throw new ApiError(404, '열 수 없는 링크예요. 기간이 끝났거나 선생님이 닫았을 수 있어요.', 'NOT_FOUND');
}
async function opened(request: Request, token: string) {
  await limit(request);
  if (!isShareToken(token)) return refuse(request);
  const ref = shareRef(tokenHash(token)), share = (await ref.get()).data();
  if (!share || !shareActive(share)) return refuse(request);
  const cls = (await db().doc(`classes/${share.classId}`).get()).data();
  if (!cls || cls.ownerUid !== share.ownerUid || cls.adminStatus === 'archived' || !await noticeOpenForOwner(share.ownerUid)) return refuse(request);
  return {ref, classId: String(share.classId), ownerUid: String(share.ownerUid), className: String(cls.name ?? '우리 반'), expiresAt: String(share.expiresAt)};
}
const fail = (error: unknown) => {
  if (error instanceof ApiError) return json({error: error.message, code: error.code}, error.status);
  console.error('Class notice family link failed', (error as {code?: string}).code ?? 'INTERNAL');
  return json({error: '알림장을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
};

export async function familyNotices(request: Request, token: string) {
  try {
    const link = await opened(request, token), now = Date.now(), today = seoulDay(now);
    const snap = await db().collection('classNotices').where('feed', '>=', feedKey(link.classId, addDays(today, -FAMILY_DAYS))).where('feed', '<=', feedKey(link.classId, addDays(today, 90))).get();
    const rows = snap.docs.map(doc => ({id: doc.id, ...doc.data() as NoticeDoc})).filter(row => row.ownerUid === link.ownerUid && familySees(row, now));
    await link.ref.update({views: FieldValue.increment(1)});
    return json({className: link.className, expiresAt: link.expiresAt, today, notices: sortNotices(rows).map(row => ({
      id: row.id, date: row.date, publishAt: row.publishAt, edited: !!row.editedAt,
      items: row.items.map(item => ({kind: item.kind, text: item.text})), files: row.files.map(file => ({id: file.id, name: file.name, kind: file.kind, size: file.size})),
    }))});
  } catch (error) {return fail(error);}
}
export async function familyFile(request: Request, token: string, noticeId: string, fileId: string) {
  try {
    const link = await opened(request, token);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(noticeId)) return await refuse(request);
    const notice = (await db().doc(`classNotices/${noticeId}`).get()).data() as NoticeDoc | undefined;
    if (!notice || notice.classId !== link.classId || notice.ownerUid !== link.ownerUid || !familySees(notice) || !notice.files.some(file => file.id === fileId)) return await refuse(request);
    return NextResponse.redirect(await downloadUrl(notice.ownerUid, fileId), {status: 302, headers: HEADERS});
  } catch (error) {return fail(error);}
}
