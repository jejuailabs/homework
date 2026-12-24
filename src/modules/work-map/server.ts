import 'server-only';
import {pg, supabaseReady} from '../data-store/pg';
import {findWorks, listWorks} from './find';
import type {Found, ListedWork} from './types';

/** The whole class searched on the ontology, for a condition in words. Berry moves onto it next. */
export async function findClassWorks(host: {ctx: {uid: string}; classId: string}, condition: unknown): Promise<Found> {
  if (!supabaseReady()) throw new Error('work map is not configured');
  return findWorks(pg(), {uid: host.ctx.uid, classId: host.classId}, condition);
}
/** Every work for the class book's list, or null while the map cannot answer for all of them: the caller then reads the originals. */
export async function listClassWorks(host: {ctx: {uid: string}; classId: string}): Promise<ListedWork[] | null> {
  if (!supabaseReady()) return null;
  try {
    const {works, map} = await listWorks(pg(), {uid: host.ctx.uid, classId: host.classId});
    return map.complete ? works : null;
  } catch (error) {console.warn('[work-map] originals used instead', (error as {code?: string}).code || 'unknown'); return null;}
}
