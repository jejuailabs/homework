import 'server-only';
import {db} from '@/lib/server/admin';
import {ApiError} from '@/lib/server/policy';
import {changeDrawer, workKeys, type Drawer} from './policy';

/**
 * 문집 서랍: the works a teacher set aside for the class book. classBookDrawers/{classId} holds only their keys; pictures
 * and words stay where they are, so a work taken down in its room is simply no longer there when the book is made.
 */
type Host = {ctx: {uid: string}; classId: string};
type Row = Drawer & {ownerUid: string; classId: string; updatedAt: string};
const ref = (classId: string) => db().doc('classBookDrawers/' + classId);
const own = (row: Row | undefined, uid: string): Drawer => row?.ownerUid === uid ? {works: row.works ?? [], out: row.out ?? []} : {works: [], out: []};

export const drawerWorks = async (host: Host) => own((await ref(host.classId).get()).data() as Row | undefined, host.ctx.uid).works;
export async function drawerCounts<T extends {id: string}>(uid: string, classes: T[]): Promise<(T & {drawer: number})[]> {
  const docs = classes.length ? await db().getAll(...classes.map(c => ref(c.id))) : [];
  return classes.map((c, n) => ({...c, drawer: own(docs[n].data() as Row | undefined, uid).works.length}));
}
/** The caller has checked that the class is the teacher's. */
export async function writeDrawer(host: Host, put: string[], take: string[]) {
  return db().runTransaction(async tx => {
    const next = changeDrawer(own((await tx.get(ref(host.classId))).data() as Row | undefined, host.ctx.uid), put, take);
    tx.set(ref(host.classId), {ownerUid: host.ctx.uid, classId: host.classId, ...next, updatedAt: new Date().toISOString()} satisfies Row);
    return {works: next.works};
  });
}
/** Only works of this teacher's own rooms of this class, or pictures they added for the book. */
export async function editDrawer(host: Host, body: Record<string, unknown>) {
  const put = workKeys(body.add ?? []), take = workKeys(body.remove ?? []);
  if (!put.length && !take.length) throw new ApiError(400, '작품을 다시 골라 주세요.');
  const rooms = [...new Set(put.filter(k => !k.startsWith('add:')).map(k => k.split(':')[0]))], added = put.filter(k => k.startsWith('add:')).map(k => k.slice(4));
  const refs = [...rooms.map(r => db().doc('exhibitions/' + r)), ...added.map(a => db().doc('classBookAdded/' + a))];
  const docs = refs.length ? await db().getAll(...refs) : [];
  if (docs.some(d => d.data()?.ownerUid !== host.ctx.uid || d.data()?.classId !== host.classId)) throw new ApiError(404, '작품을 찾을 수 없어요. 화면을 새로 고쳐 주세요.');
  return writeDrawer(host, put, take);
}
