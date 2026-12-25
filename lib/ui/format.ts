export function humanizeCode(value?: string | null): string {
  if (!value) return "";
  const text = String(value).replace(/[_-]+/g, " ").trim().toLowerCase();
  if (!text) return "";
  const capitalized = text.charAt(0).toUpperCase() + text.slice(1);
  return capitalized.replace(/\b(tms|rto|awb|ndr|cod|llm)\b/g, (token) => token.toUpperCase());
}

export function formatLanguage(value?: string | null): string {
  if (!value) return "—";
  const v = value.toLowerCase();
  if (v === "hi") return "Hindi";
  if (v === "ta") return "Tamil";
  if (v === "en") return "English";
  if (v === "hinglish") return "Hinglish";
  return humanizeCode(value);
}

export function isCustomerSender(sender?: string | null): boolean {
  const s = (sender || "").toLowerCase();
  return s === "customer" || s === "user";
}

export function isDeskSender(sender?: string | null): boolean {
  const s = (sender || "").toLowerCase();
  return s === "desk" || s === "human" || s === "agent_human";
}

export function opsSenderLabel(sender?: string | null): string {
  const s = (sender || "").toLowerCase();
  if (s === "customer" || s === "user") return "Customer";
  if (s === "desk" || s === "human" || s === "agent_human") return "Desk";
  if (s === "system") return "System";
  return "Agent";
}

export function chatSenderLabel(sender?: string | null): string {
  const s = (sender || "").toLowerCase();
  if (s === "customer" || s === "user") return "You";
  if (s === "desk" || s === "human" || s === "agent_human") return "Delivery team";
  return "Dellivery";
}

export function formatAge(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const mins = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h ago`;
}

export function formatTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatFullDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

export type QueueStatus = "Needs human" | "Waiting" | "Rescued" | "RTO" | "Closed" | "Unknown";

export function queueStatusLabel(item: { state?: string | null; status?: string | null; needs_human?: boolean | null }): QueueStatus {
  const s = (item.state || item.status || "").toUpperCase();
  if (s === "HANDOFF" || s === "NEEDS_HUMAN" || item.needs_human) return "Needs human";
  if (s === "DONE" || s === "RESCUED") return "Rescued";
  if (s === "RTO" || s === "RTO_CONFIRMED") return "RTO";
  if (s === "OPTED_OUT" || s === "CLOSED") return "Closed";
  if (s) return "Waiting";
  return "Unknown";
}

export function queueStatusTone(label: QueueStatus): string {
  switch (label) {
    case "Needs human":
      return "border-red-200 bg-red-50 text-red-800";
    case "Rescued":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "RTO":
      return "border-slate-200 bg-slate-100 text-slate-700";
    case "Closed":
      return "border-slate-200 bg-slate-50 text-slate-600";
    case "Waiting":
      return "border-amber-200 bg-amber-50 text-amber-900";
    default:
      return "border-slate-200 bg-slate-50 text-slate-600";
  }
}

export function queueStatusDot(label: QueueStatus): string {
  switch (label) {
    case "Needs human":
      return "bg-red-500";
    case "Rescued":
      return "bg-emerald-500";
    case "RTO":
      return "bg-slate-400";
    case "Closed":
      return "bg-slate-400";
    case "Waiting":
      return "bg-amber-500";
    default:
      return "bg-slate-400";
  }
}

export function eventLabel(type?: string | null): string {
  if (!type) return "Event";
  const map: Record<string, string> = {
    ops_takeover: "Desk took over",
    ops_release: "Released back to bot",
    desk_message: "Desk replied",
    tms_write_ok: "TMS write confirmed",
    tms_write_ok_batch: "TMS write confirmed (batch)",
    tms_write_pending: "TMS write pending retry",
    tms_write_terminal_error: "TMS write failed",
    opt_out_local_only: "Opt-out saved locally",
    outcome_applied: "Outcome applied",
    reminder_sent: "Reminder sent",
    ai_summary: "AI summary generated",
  };
  return map[type] ?? humanizeCode(type);
}

export function eventAccent(type?: string | null): string {
  const t = type || "";
  if (t.includes("terminal_error") || t.includes("failed")) return "border-red-400 bg-red-50 text-red-900";
  if (t.includes("write_ok") || t.includes("applied") || t.includes("resolved")) return "border-emerald-400 bg-emerald-50 text-emerald-900";
  if (t.includes("pending") || t.includes("reminder")) return "border-amber-400 bg-amber-50 text-amber-900";
  if (t === "ops_takeover" || t === "ops_release") return "border-sky-300 bg-sky-50 text-sky-900";
  return "border-line bg-white text-ink-soft";
}
