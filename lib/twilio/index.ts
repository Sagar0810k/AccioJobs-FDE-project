/** Twilio voice over its REST API (no SDK). Mock mode until all three env values are set. */
function config() {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from = process.env.TWILIO_FROM_NUMBER?.trim();
  return sid && token && from ? { sid, token, from } : null;
}

export type CallResult =
  | { ok: true; mock: boolean; callSid: string; status: string }
  | { ok: false; error: string };

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function twilio(path: string, form?: Record<string, string>, fetchFn: typeof fetch = fetch): Promise<CallResult> {
  const c = config()!;
  try {
    const res = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.sid)}/${path}`, {
      method: form ? "POST" : "GET",
      headers: { authorization: `Basic ${Buffer.from(`${c.sid}:${c.token}`).toString("base64")}` },
      body: form ? new URLSearchParams(form) : undefined,
    });
    if (!res.ok) return { ok: false, error: `twilio_http_${res.status}` };
    const data = (await res.json()) as { sid: string; status: string };
    return { ok: true, mock: false, callSid: data.sid, status: data.status };
  } catch {
    return { ok: false, error: "twilio_unavailable" };
  }
}

export async function startCall(to: string, message: string, fetchFn?: typeof fetch): Promise<CallResult> {
  const c = config();
  if (!c) return { ok: true, mock: true, callSid: `MOCK${Date.now()}`, status: "queued" };
  return twilio("Calls.json", { To: to, From: c.from, Twiml: `<Response><Say>${xml(message)}</Say></Response>` }, fetchFn);
}

export async function getCall(callSid: string, fetchFn?: typeof fetch): Promise<CallResult> {
  if (!config()) return { ok: true, mock: true, callSid, status: "completed" };
  return twilio(`Calls/${callSid}.json`, undefined, fetchFn);
}
