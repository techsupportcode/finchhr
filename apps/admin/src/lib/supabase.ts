import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? "";

// Browser-only client. The console is a signed-in tool, so data is fetched in
// the browser and every row is still checked by the database (RLS).
export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: "finchhr-console-auth",
  },
});

export async function callAuthFunction<T>(name: "auth-start" | "auth-verify", body: unknown): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
    body: JSON.stringify(body),
  });
  try {
    return (await res.json()) as T;
  } catch {
    return { ok: false, error: "server_error" } as T;
  }
}

/** A stable random ID for this browser. The "web-" prefix tells the server it's the console. */
export function browserId(): string {
  const KEY = "finchhr-console-browser";
  let id = window.localStorage.getItem(KEY);
  if (!id) {
    id = `web-${crypto.randomUUID()}`;
    window.localStorage.setItem(KEY, id);
  }
  return id;
}
