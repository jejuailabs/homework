import 'server-only';
import {db} from '@/lib/server/admin';
import {autoTidyAccess, autoTidyAllowed, type AutoTidyAccess} from './policy';

const EVERY_MS = 60_000;
let cached: {at: number; value: AutoTidyAccess} | undefined;
const roles = new Map<string, {at: number; role: string}>();
async function access() {
  if (cached && Date.now() - cached.at < EVERY_MS) return cached.value;
  const value = autoTidyAccess((await db().doc('featureAccess/photoAutoTidy').get()).data());
  cached = {at: Date.now(), value};
  return value;
}
/** Are photos of this teacher's class tidied by themselves? Any doubt means no: the upload itself must never fail on this. */
export async function autoTidyFor(ownerUid: unknown): Promise<boolean> {
  if (typeof ownerUid !== 'string' || !ownerUid) return false;
  try {
    const config = await access();
    if (config.mode === 'off') return false;
    let known = roles.get(ownerUid);
    if (!known || Date.now() - known.at > EVERY_MS) {
      known = {at: Date.now(), role: String((await db().doc(`platformRoles/${ownerUid}`).get()).data()?.role || 'teacher')};
      roles.set(ownerUid, known); if (roles.size > 5000) roles.delete(roles.keys().next().value!);
    }
    return autoTidyAllowed(config, ownerUid, known.role, process.env.PHOTO_AUTO_TIDY_DISABLED);
  } catch {console.error('[photo-tidy] access unreadable'); return false;}
}
