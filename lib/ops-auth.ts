import { timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

function safeEqual(a: string, b: string): boolean {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  if (aa.length !== bb.length) return false;
  return timingSafeEqual(aa, bb);
}

function parseBasicPassword(auth: string): string | null {
  if (!auth.toLowerCase().startsWith("basic ")) return null;
  const b64 = auth.slice(6).trim();
  if (!b64) return null;
  try {
    const decoded = Buffer.from(b64, "base64").toString("utf8");
    // format user:password (password may contain ':')
    const idx = decoded.indexOf(":");
    if (idx < 0) return null;
    return decoded.slice(idx + 1);
  } catch {
    return null;
  }
}

export function isOpsAuthorized(request: Request): boolean {
  const env = getEnv();
  const password = env.OPS_PASSWORD;
  if (!password) return false;

  const x = request.headers.get("x-ops-password");
  if (x && safeEqual(x, password)) return true;

  const auth = request.headers.get("authorization");
  if (!auth) return false;

  if (auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    return token.length > 0 && safeEqual(token, password);
  }

  const basic = parseBasicPassword(auth);
  if (basic !== null) return safeEqual(basic, password);

  return false;
}

export function opsUnauthorizedResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
    status: 401,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "www-authenticate": 'Basic realm="ops"',
      "cache-control": "no-store",
    },
  });
}
