import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createMockDb } from "./mockdb";

type DemoGlobal = { __xfqTestDb?: SupabaseClient; __xfqDemo?: ReturnType<typeof createMockDb> };

/** Demo mode (XFQ_DEMO=1): an in-memory database, no Supabase needed. Data is lost on restart. */
export function demo() {
  const g = globalThis as DemoGlobal;
  if (process.env.XFQ_DEMO !== "1") return null;
  g.__xfqDemo ??= createMockDb();
  return g.__xfqDemo;
}

let serverClient: SupabaseClient | null = null;

/** Server-only client with the service role key. Never import this in client components. */
export function db(): SupabaseClient {
  // Tests inject an in-memory stand-in (see tests/mockdb.ts).
  const testDb = (globalThis as DemoGlobal).__xfqTestDb;
  if (testDb) return testDb;
  const d = demo();
  if (d) return d.client as unknown as SupabaseClient;
  if (serverClient) return serverClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local",
    );
  }
  serverClient = createClient(url, key, { auth: { persistSession: false } });
  return serverClient;
}
