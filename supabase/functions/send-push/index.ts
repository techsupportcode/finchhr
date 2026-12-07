// Drains queued notifications to phones through Expo's push service.
//
// Called by a database trigger (pg_net) whenever notifications are inserted.
// It takes no input and can only send notifications that are already queued,
// each exactly once, so it needs no caller authentication.
// Optional secret: EXPO_ACCESS_TOKEN (if push security is enabled on the Expo project).
import { adminClient, corsHeaders, json } from "../_shared/common.ts";

const EXPO_URL = "https://exp.host/--/api/v2/push/send";
const BATCH = 200;
const MAX_ROUNDS = 5;

type Row = { id: string; employee_id: string; kind: string; title: string; body: string | null; data: Record<string, unknown>; push_token: string | null };
type Ticket = { status: "ok" | "error"; message?: string; details?: { error?: string } };

async function sendChunk(rows: Row[]): Promise<Ticket[]> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const token = Deno.env.get("EXPO_ACCESS_TOKEN");
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(EXPO_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(
      rows.map((r) => ({
        to: r.push_token,
        title: r.title,
        body: r.body ?? undefined,
        sound: "default",
        channelId: "default",
        data: { ...r.data, kind: r.kind, notification_id: r.id },
      })),
    ),
  });
  if (!res.ok) throw new Error(`Expo push ${res.status}: ${await res.text()}`);
  const payload = (await res.json()) as { data?: Ticket[] };
  return payload.data ?? [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const db = adminClient();
  const totals = { sent: 0, skipped: 0, failed: 0 };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data, error } = await db.rpc("claim_push_batch", { _limit: BATCH });
    if (error) {
      console.error("send-push claim:", error.message);
      return json({ ok: false, error: "claim_failed" }, 500);
    }
    const rows = (data ?? []) as Row[];
    if (rows.length === 0) break;

    const sent: string[] = [];
    const skipped: string[] = [];
    const failed: string[] = [];
    const dead: string[] = [];

    const withToken = rows.filter((r) => r.push_token?.startsWith("ExponentPushToken") || r.push_token?.startsWith("ExpoPushToken"));
    for (const r of rows) if (!withToken.includes(r)) skipped.push(r.id);

    for (let i = 0; i < withToken.length; i += 100) {
      const chunk = withToken.slice(i, i + 100);
      try {
        const tickets = await sendChunk(chunk);
        chunk.forEach((r, j) => {
          const t = tickets[j];
          if (t?.status === "ok") sent.push(r.id);
          else {
            failed.push(r.id);
            if (t?.details?.error === "DeviceNotRegistered" && r.push_token) dead.push(r.push_token);
          }
        });
      } catch (err) {
        console.error("send-push chunk:", err instanceof Error ? err.message : err);
        failed.push(...chunk.map((r) => r.id));
      }
    }

    const { error: finishErr } = await db.rpc("finish_push_batch", { _sent: sent, _skipped: skipped, _failed: failed, _dead_tokens: dead });
    if (finishErr) console.error("send-push finish:", finishErr.message);
    totals.sent += sent.length;
    totals.skipped += skipped.length;
    totals.failed += failed.length;
    if (rows.length < BATCH) break;
  }

  return json({ ok: true, ...totals });
});
