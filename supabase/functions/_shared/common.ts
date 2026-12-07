// Shared helpers for FinchHR edge functions.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function fail(error: string, status = 400, extra: Record<string, unknown> = {}): Response {
  return json({ ok: false, error, ...extra }, status);
}

function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed.default) return parsed.default;
    } catch {
      // fall through
    }
  }
  throw new Error("No service key available to the function");
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const encoder = new TextEncoder();

export async function hmac(message: string): Promise<string> {
  // OTP_PEPPER if set, else the service key (server-only secret). Rotating
  // either only invalidates codes issued in the last 10 minutes.
  const pepper = Deno.env.get("OTP_PEPPER") || serviceKey();
  if (pepper.length < 32) throw new Error("OTP pepper is too short");
  const key = await crypto.subtle.importKey("raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function sixDigitCode(): string {
  const buf = new Uint32Array(1);
  // Rejection sampling keeps the distribution uniform.
  const limit = Math.floor(0xffffffff / 1_000_000) * 1_000_000;
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

export function maskPhone(phone: string): string {
  return phone.length <= 6 ? "••••" : `${phone.slice(0, 4)} •••• ${phone.slice(-3)}`;
}

export const STAFF_ID_RE = /^[A-Z0-9][A-Z0-9\-\/]{1,31}$/;
export const DEVICE_ID_RE = /^[A-Za-z0-9\-_]{16,128}$/;

export function normaliseStaffId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toUpperCase();
  return STAFF_ID_RE.test(v) ? v : null;
}
