import 'server-only';
import {pg, supabaseReady} from '../data-store/pg';
import {findWorks} from './find';
import type {Found} from './types';

/** The whole class searched on the ontology. Not used by any screen yet: the class book and Berry move onto it next. */
export async function findClassWorks(host: {ctx: {uid: string}; classId: string}, condition: unknown): Promise<Found> {
  if (!supabaseReady()) throw new Error('work map is not configured');
  return findWorks(pg(), {uid: host.ctx.uid, classId: host.classId}, condition);
}
