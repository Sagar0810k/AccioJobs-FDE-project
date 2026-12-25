export type OpsStoredUser = {
  username: string;
  display_name?: string;
  role?: string;
  kind?: string;
};

export type OpsStoredAuth =
  | { kind: "token"; token: string; user: OpsStoredUser | null }
  | { kind: "password"; password: string };

const TOKEN_KEY = "ops_token";
const USER_KEY = "ops_user";
const PASSWORD_KEY = "ops_password";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function getStoredOpsAuth(): OpsStoredAuth | null {
  const s = storage();
  if (!s) return null;
  const token = s.getItem(TOKEN_KEY);
  if (token) {
    let user: OpsStoredUser | null = null;
    try {
      const raw = s.getItem(USER_KEY);
      if (raw) user = JSON.parse(raw) as OpsStoredUser;
    } catch {
      user = null;
    }
    return { kind: "token", token, user };
  }
  const password = s.getItem(PASSWORD_KEY);
  if (password) return { kind: "password", password };
  return null;
}

export function storeOpsToken(token: string, user: OpsStoredUser | null): void {
  const s = storage();
  if (!s) return;
  s.removeItem(PASSWORD_KEY);
  s.setItem(TOKEN_KEY, token);
  if (user) s.setItem(USER_KEY, JSON.stringify(user));
  else s.removeItem(USER_KEY);
}

export function storeOpsPassword(password: string): void {
  const s = storage();
  if (!s) return;
  s.removeItem(TOKEN_KEY);
  s.removeItem(USER_KEY);
  s.setItem(PASSWORD_KEY, password);
}

export function clearStoredOpsAuth(): void {
  const s = storage();
  if (!s) return;
  s.removeItem(TOKEN_KEY);
  s.removeItem(USER_KEY);
  s.removeItem(PASSWORD_KEY);
}

export function opsAuthHeaders(auth: OpsStoredAuth | null): Record<string, string> {
  if (!auth) return {};
  if (auth.kind === "token") return { authorization: `Bearer ${auth.token}` };
  return { "x-ops-password": auth.password };
}

export type OpsLoginResult =
  | { ok: true; mode: "agent"; token: string; user: OpsStoredUser }
  | { ok: true; mode: "shared" }
  | { ok: false; error: string };

/**
 * Signs in via /api/ops/auth/login.
 * - With a username: named agent login -> bearer session token stored in sessionStorage.
 * - Without a username: legacy shared OPS_PASSWORD -> password stored in sessionStorage.
 */
export async function loginOps(input: { username: string; password: string }): Promise<OpsLoginResult> {
  try {
    const res = await fetch("/api/ops/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: input.username.trim(), password: input.password }),
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      retry_after_s?: number;
      token?: string;
      mode?: string;
      user?: { username: string; display_name?: string; role?: string; kind?: string };
    } | null;
    if (res.ok && json?.ok) {
      if (json.token && json.user) {
        const user: OpsStoredUser = { ...json.user, kind: json.user.kind ?? "agent" };
        storeOpsToken(json.token, user);
        return { ok: true, mode: "agent", token: json.token, user };
      }
      storeOpsPassword(input.password);
      return { ok: true, mode: "shared" };
    }
    if (res.status === 429 || json?.error === "too_many_attempts") {
      const secs =
        typeof json?.retry_after_s === "number" && json.retry_after_s > 0
          ? Math.ceil(json.retry_after_s)
          : 60;
      const mins = Math.ceil(secs / 60);
      return {
        ok: false,
        error: `Too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`,
      };
    }
    if (res.status === 503) {
      return { ok: false, error: "Sign-in is temporarily unavailable. Please try again." };
    }
    if (res.status === 401) {
      return {
        ok: false,
        error: input.username.trim()
          ? "Wrong username or password."
          : "Wrong ops password or access denied.",
      };
    }
    return { ok: false, error: "Could not sign in. Try again." };
  } catch {
    return { ok: false, error: "Could not sign in. Check your connection and try again." };
  }
}

export async function logoutOps(auth: OpsStoredAuth | null): Promise<void> {
  if (auth?.kind === "token") {
    try {
      await fetch("/api/ops/auth/logout", {
        method: "POST",
        headers: { authorization: `Bearer ${auth.token}` },
      });
    } catch {
      // Local sign-out still proceeds.
    }
  }
  clearStoredOpsAuth();
}
