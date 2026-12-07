// Step 2 of sign-in: code + device → binds the phone and returns a session.
//
// Errors: bad_request, invalid_challenge, expired, too_many_attempts,
// wrong_code (with attempts_left), wrong_device, not_active,
// device_locked, device_in_use
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { adminClient, corsHeaders, DEVICE_ID_RE, fail, hmac, json, timingSafeEqual } from "../_shared/common.ts";

const MAX_ATTEMPTS = 5;
const CODE_RE = /^[0-9]{6}$/;

type DeviceInfo = { id?: unknown; platform?: unknown; model?: unknown; os_version?: unknown; app_version?: unknown };

const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  let body: { challenge_id?: unknown; code?: unknown; device?: DeviceInfo };
  try {
    body = await req.json();
  } catch {
    return fail("bad_request");
  }
  const challengeId = typeof body.challenge_id === "string" ? body.challenge_id : null;
  const code = typeof body.code === "string" ? body.code.trim() : null;
  const device = body.device ?? {};
  const deviceId = typeof device.id === "string" && DEVICE_ID_RE.test(device.id) ? device.id : null;
  const isWeb = deviceId?.startsWith("web-") ?? false;
  const platform = device.platform === "ios" || device.platform === "android" || (isWeb && device.platform === "web") ? device.platform : null;
  if (!challengeId || !code || !CODE_RE.test(code) || !deviceId || !platform) return fail("bad_request");

  const db = adminClient();

  const { data: ch } = await db
    .from("otp_challenges")
    .select("id, employee_id, device_id, code_hash, attempts, expires_at, consumed_at")
    .eq("id", challengeId)
    .maybeSingle();
  if (!ch || ch.consumed_at) return fail("invalid_challenge", 400);
  if (ch.device_id !== deviceId) return fail("wrong_device", 400);
  if (new Date(ch.expires_at).getTime() < Date.now()) return fail("expired", 400);
  if (ch.attempts >= MAX_ATTEMPTS) return fail("too_many_attempts", 429);

  // Count the attempt before checking, so parallel guesses can't skip the limit.
  const { data: bumped } = await db
    .from("otp_challenges")
    .update({ attempts: ch.attempts + 1 })
    .eq("id", ch.id)
    .eq("attempts", ch.attempts)
    .is("consumed_at", null)
    .select("id")
    .maybeSingle();
  if (!bumped) return fail("invalid_challenge", 409);

  const expected = await hmac(`${ch.id}:${code}`);
  if (!timingSafeEqual(expected, ch.code_hash)) {
    return fail("wrong_code", 400, { attempts_left: Math.max(0, MAX_ATTEMPTS - (ch.attempts + 1)) });
  }

  const { data: consumed } = await db
    .from("otp_challenges")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", ch.id)
    .is("consumed_at", null)
    .select("id")
    .maybeSingle();
  if (!consumed) return fail("invalid_challenge", 409);

  const { data: emp } = await db
    .from("employees")
    .select("id, first_name, last_name, status, auth_user_id")
    .eq("id", ch.employee_id)
    .maybeSingle();
  if (!emp || emp.status === "exited") return fail("not_active", 403);

  // Phones: re-check device rules (another phone may have been bound meanwhile).
  // Browsers (HR console) are never bound; auth-start already checked the role.
  let alreadyBound = isWeb;
  if (!isWeb) {
    const { data: activeDevices } = await db
      .from("devices")
      .select("id, employee_id, device_id")
      .is("revoked_at", null)
      .or(`employee_id.eq.${emp.id},device_id.eq.${deviceId}`);
    for (const d of activeDevices ?? []) {
      if (d.employee_id === emp.id && d.device_id !== deviceId) return fail("device_locked", 409);
      if (d.employee_id !== emp.id && d.device_id === deviceId) return fail("device_in_use", 409);
      if (d.employee_id === emp.id && d.device_id === deviceId) alreadyBound = true;
    }
  }

  // Each staff member gets a login with a synthetic address that is never mailed.
  const domain = Deno.env.get("STAFF_EMAIL_DOMAIN") ?? "staff.finchglowholdings.com";
  const email = `${emp.id}@${domain}`;
  if (!emp.auth_user_id) {
    const { error: createErr } = await db.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { employee_id: emp.id, app: "finchhr" },
    });
    if (createErr && !/already|exists|registered/i.test(createErr.message)) {
      console.error("auth-verify createUser:", createErr.message);
      return fail("server_error", 500);
    }
  }

  const { data: link, error: linkErr } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (linkErr || !link?.properties?.hashed_token || !link.user) {
    console.error("auth-verify generateLink:", linkErr?.message);
    return fail("server_error", 500);
  }

  if (emp.auth_user_id !== link.user.id) {
    const { error: linkEmpErr } = await db.from("employees").update({ auth_user_id: link.user.id }).eq("id", emp.id);
    if (linkEmpErr) {
      console.error("auth-verify link employee:", linkEmpErr.message);
      return fail("server_error", 500);
    }
  }

  if (!alreadyBound) {
    const { error: devErr } = await db.from("devices").insert({
      employee_id: emp.id,
      device_id: deviceId,
      platform,
      model: str(device.model),
      os_version: str(device.os_version, 40),
      app_version: str(device.app_version, 40),
    });
    if (devErr) {
      // Unique index lost a race: someone bound a phone first.
      console.error("auth-verify bind device:", devErr.message);
      return fail("device_locked", 409);
    }
  }

  const sessionClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: verified, error: otpErr } = await sessionClient.auth.verifyOtp({
    type: "magiclink",
    token_hash: link.properties.hashed_token,
  });
  if (otpErr || !verified.session) {
    console.error("auth-verify verifyOtp:", otpErr?.message);
    return fail("server_error", 500);
  }

  return json({
    ok: true,
    session: {
      access_token: verified.session.access_token,
      refresh_token: verified.session.refresh_token,
      expires_at: verified.session.expires_at,
    },
    employee: { id: emp.id, first_name: emp.first_name, last_name: emp.last_name },
  });
});
