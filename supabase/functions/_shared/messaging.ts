// Delivers sign-in codes. WhatsApp through WATI first, SMS through Termii as fallback.
// Configure with secrets:
//   WATI_API_URL, WATI_API_TOKEN, WATI_OTP_TEMPLATE (an approved authentication template with one {{1}} parameter)
//   TERMII_API_KEY, TERMII_SENDER_ID (optional SMS fallback)

export type Channel = "whatsapp" | "sms";

export function availableChannel(): Channel | null {
  if (Deno.env.get("WATI_API_URL") && Deno.env.get("WATI_API_TOKEN") && Deno.env.get("WATI_OTP_TEMPLATE")) return "whatsapp";
  if (Deno.env.get("TERMII_API_KEY")) return "sms";
  return null;
}

async function sendWhatsApp(phone: string, code: string): Promise<void> {
  const base = Deno.env.get("WATI_API_URL")!.replace(/\/$/, "");
  const res = await fetch(`${base}/api/v1/sendTemplateMessage?whatsappNumber=${encodeURIComponent(phone.replace(/^\+/, ""))}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("WATI_API_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      template_name: Deno.env.get("WATI_OTP_TEMPLATE"),
      broadcast_name: "finchhr_sign_in",
      parameters: [{ name: "1", value: code }],
    }),
  });
  if (!res.ok) throw new Error(`WATI ${res.status}: ${await res.text()}`);
}

async function sendSms(phone: string, code: string): Promise<void> {
  const res = await fetch("https://api.ng.termii.com/api/sms/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: Deno.env.get("TERMII_API_KEY"),
      to: phone.replace(/^\+/, ""),
      from: Deno.env.get("TERMII_SENDER_ID") ?? "FinchHR",
      sms: `Your FinchHR sign-in code is ${code}. It expires in 10 minutes. Don't share it with anyone.`,
      type: "plain",
      channel: "dnd",
    }),
  });
  if (!res.ok) throw new Error(`Termii ${res.status}: ${await res.text()}`);
}

export async function sendCode(channel: Channel, phone: string, code: string): Promise<void> {
  if (channel === "whatsapp") {
    try {
      await sendWhatsApp(phone, code);
      return;
    } catch (err) {
      if (!Deno.env.get("TERMII_API_KEY")) throw err;
      console.error("WhatsApp send failed, falling back to SMS:", err instanceof Error ? err.message : err);
    }
  }
  await sendSms(phone, code);
}
