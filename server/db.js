import 'dotenv/config';
import { createSupabaseAdapter } from './adapters/supabase.js';

const useSqlite =
  process.env.DB_DRIVER === 'sqlite' ||
  !(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);

// Lazy-load SQLite adapter only when not using Supabase so Vercel Node runtimes never load node:sqlite unnecessarily
const sqliteModule = useSqlite ? await import('./adapters/sqlite.js') : null;

let cachedStore = null;

export function getStore() {
  if (cachedStore) return cachedStore;

  if (!useSqlite) {
    cachedStore = createSupabaseAdapter({
      url: process.env.SUPABASE_URL,
      secretKey: process.env.SUPABASE_SECRET_KEY,
    });
  } else {
    cachedStore = sqliteModule.createSqliteAdapter();
  }

  return cachedStore;
}
