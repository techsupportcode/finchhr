// Step 1 of sign-in: Staff ID + device → one-time code to the phone HR has on file.
//
// Errors: bad_request, not_found, not_active, no_phone, device_locked,
// device_in_use, too_many_codes, messaging_not_configured, send_failed
//
// Browser sign-in (HR console): device IDs starting with "web-" skip phone
// binding, and are only allowed for people with an admin role.
//
// Build mode: until WhatsApp/SMS is configured, staff IDs starting with "TEST"
// get the code back in the response. Real staff IDs never do, and once a
// messaging provider is set up this switches off by itself.
import { adminClient, corsHeaders, DEVICE_ID_RE, fail, hmac, json, maskPhone, normaliseStaffId, sixDigitCode } from "../_shared/common.ts";
import { availableChannel, sendCode } from "../_shared/messaging.ts";

const CODE_TTL_MINUTES = 10;
const CONSOLE_ROLES = ["super_admin", "hr_admin", "gmd", "internal_audit", "operations_admin", "subsidiary_head", "department_head", "branch_manager"];
const MAX_CODES_PER_HOUR = 5;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  let body: { staff_id?: unknown; device_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail("bad_request");
  }
  const staffId = normaliseStaffId(body.staff_id);
  const deviceId = typeof body.device_id === "string" && DEVICE_ID_RE.test(body.device_id) ? body.device_id : null;
  if (!staffId || !deviceId) return fail("bad_request");

  const db = adminClient();

  const { data: emp, error: empErr } = await db
    .from("employees")
    .select("id, first_name, status")
    .eq("staff_id", staffId)
    .maybeSingle();
  if (empErr) {
    console.error("auth-start employee lookup:", empErr.message);
    return fail("server_error", 500);
  }
  if (!emp) return fail("not_found", 404);
  if (emp.status === "exited") return fail("not_active", 403);

  const { data: priv } = await db.from("employee_private").select("phone_e164").eq("employee_id", emp.id).maybeSingle();
  const phone = priv?.phone_e164 as string | undefined;

  const devMode = availableChannel() === null && staffId.startsWith("TEST");
  if (!phone && !devMode) return fail("no_phone", 409);

  const isWeb = deviceId.startsWith("web-");
  if (isWeb) {
    const { count: roleCount } = await db
      .from("role_assignments")
      .select("id", { count: "exact", head: true })
      .eq("employee_id", emp.id)
      .in("role", CONSOLE_ROLES);
    if (!roleCount) return fail("console_not_allowed", 403);
  } else {
    // One phone per person, one person per phone.
    const { data: activeDevices } = await db
      .from("devices")
      .select("employee_id, device_id")
      .is("revoked_at", null)
      .or(`employee_id.eq.${emp.id},device_id.eq.${deviceId}`);
    for (const d of activeDevices ?? []) {
      if (d.employee_id === emp.id && d.device_id !== deviceId) return fail("device_locked", 409);
      if (d.employee_id !== emp.id && d.device_id === deviceId) return fail("device_in_use", 409);
    }
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from("otp_challenges")
    .select("id", { count: "exact", head: true })
    .eq("employee_id", emp.id)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_CODES_PER_HOUR) return fail("too_many_codes", 429);

  const channel = devMode ? "dev" : availableChannel();
  if (!channel) return fail("messaging_not_configured", 503);

  const challengeId = crypto.randomUUID();
  const code = sixDigitCode();
  const { error: insErr } = await db.from("otp_challenges").insert({
    id: challengeId,
    employee_id: emp.id,
    device_id: deviceId,
    code_hash: await hmac(`${challengeId}:${code}`),
    channel,
    expires_at: new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000).toISOString(),
  });
  if (insErr) {
    console.error("auth-start challenge insert:", insErr.message);
    return fail("server_error", 500);
  }

  if (channel !== "dev") {
    try {
      await sendCode(channel, phone!, code);
    } catch (err) {
      console.error("auth-start send:", err instanceof Error ? err.message : err);
      return fail("send_failed", 502);
    }
  }

  return json({
    ok: true,
    challenge_id: challengeId,
    channel,
    masked_phone: phone ? maskPhone(phone) : null,
    first_name: emp.first_name,
    expires_in: CODE_TTL_MINUTES * 60,
    ...(channel === "dev" ? { dev_code: code } : {}),
  });
});
