import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

const SCRYPT_KEYLEN = 64;

/** Hashes an agent password with scrypt and a random salt. Format: scrypt$saltHex$hashHex. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const saltHex = parts[1] ?? "";
  const hashHex = parts[2] ?? "";
  if (!saltHex || !hashHex) return false;
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    if (salt.length === 0 || expected.length !== SCRYPT_KEYLEN) return false;
    const actual = scryptSync(password, salt, SCRYPT_KEYLEN);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (!auth || !auth.toLowerCase().startsWith("bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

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
