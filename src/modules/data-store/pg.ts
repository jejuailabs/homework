import 'server-only';
import postgres from 'postgres';

/** One small pool per serverless instance, through the transaction pooler (port 6543: no prepared statements). */
let client: postgres.Sql | undefined;
export const supabaseReady = () => !!process.env.OURCLASS_DATABASE_URL;
export const pg = () => client ??= postgres(process.env.OURCLASS_DATABASE_URL!, {prepare: false, max: 3, idle_timeout: 20, connect_timeout: 5, onnotice: () => {}});
export const killed = () => process.env.SUPABASE_STORE_DISABLED === 'true';
