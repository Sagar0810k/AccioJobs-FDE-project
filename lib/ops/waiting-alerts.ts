import { queueStatusLabel } from "@/lib/ui/format";

export const WAITING_WARN_MS = 30 * 60_000;
export const WAITING_URGENT_MS = 2 * 60 * 60_000;

export type WaitingAlert = {
  level: "warn" | "urgent";
  waitingMs: number;
  sinceIso: string;
};

export type WaitingAlertItem = {
  state?: string | null;
  status?: string | null;
  needs_human?: boolean | null;
  handoff_at?: string | null;
  last_message_at?: string | null;
  updated_at?: string | null;
  contacted_at?: string | null;
  created_at?: string | null;
};

function validIso(value?: string | null): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? value : null;
}

export function waitingSinceIso(item: WaitingAlertItem): string | null {
  return (
    validIso(item.handoff_at) ||
    validIso(item.last_message_at) ||
    validIso(item.updated_at) ||
    validIso(item.contacted_at) ||
    validIso(item.created_at) ||
    null
  );
}

/**
 * Pure waiting-time alert for queue items. Only needs-human cases raise alerts.
 * `now` is passed in so the helper stays deterministic and testable.
 */
export function getWaitingAlert(item: WaitingAlertItem, now: Date): WaitingAlert | null {
  if (queueStatusLabel(item) !== "Needs human") return null;
  const since = waitingSinceIso(item);
  if (!since) return null;
  const sinceMs = Date.parse(since);
  const nowMs = now.getTime();
  if (!Number.isFinite(sinceMs) || !Number.isFinite(nowMs)) return null;
  const waitingMs = Math.max(0, nowMs - sinceMs);
  if (waitingMs >= WAITING_URGENT_MS) return { level: "urgent", waitingMs, sinceIso: since };
  if (waitingMs >= WAITING_WARN_MS) return { level: "warn", waitingMs, sinceIso: since };
  return null;
}

export function formatWaitingDuration(ms: number): string {
  const mins = Math.max(0, Math.floor(ms / 60_000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins ? `${hours}h ${remMins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days}d ${remHours}h` : `${days}d`;
}
