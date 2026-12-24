"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type ConversationItem = {
  id: string;
  awb?: string | null;
  brand?: string | null;
  reason_code?: string | null;
  language?: string | null;
  state?: string | null;
  status?: string | null;
  needs_human?: boolean | null;
  last_reason?: string | null;
  why?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  last_message_at?: string | null;
};

type ConversationsResponse = {
  items?: ConversationItem[];
  next_cursor?: string | null;
  error?: string;
};

type MetricsResponse = {
  metrics?: Record<string, unknown>;
  error?: string;
};

const TABS = ["Needs human", "Waiting", "Rescued", "RTO", "All"] as const;
type Tab = (typeof TABS)[number];

function getPassword() {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem("ops_password") || "";
}

function setPassword(v: string) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem("ops_password", v);
}

function clearPassword() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem("ops_password");
}

function fmtAge(iso?: string | null) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const diffMs = Date.now() - d.getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h ago`;
}

function fmtDate(iso?: string | null) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString();
}

function normState(v?: string | null) {
  return (v || "").toUpperCase();
}

function statusLabel(item: ConversationItem) {
  const s = normState(item.state || item.status);
  if (s === "HANDOFF" || s === "NEEDS_HUMAN" || item.needs_human) return "Needs human";
  if (s === "DONE" || s === "RESCUED") return "Rescued";
  if (s === "RTO" || s === "RTO_CONFIRMED") return "RTO";
  if (s === "OPTED_OUT" || s === "CLOSED") return "Closed";
  if (s) return "Waiting";
  return "Unknown";
}

function statusTone(label: string) {
  switch (label) {
    case "Needs human": return "bg-red-100 text-red-800 border-red-200";
    case "Rescued": return "bg-green-100 text-green-800 border-green-200";
    case "RTO": return "bg-slate-100 text-slate-800 border-slate-200";
    case "Closed": return "bg-slate-100 text-slate-700 border-slate-200";
    case "Waiting": return "bg-amber-100 text-amber-800 border-amber-200";
    default: return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

function tabMatch(tab: Tab, item: ConversationItem) {
  const label = statusLabel(item);
  if (tab === "All") return true;
  if (tab === "Needs human") return label === "Needs human";
  if (tab === "Waiting") return label === "Waiting";
  if (tab === "Rescued") return label === "Rescued";
  if (tab === "RTO") return label === "RTO";
  return true;
}

function asMetricNumber(v: unknown) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

function metricEntries(metrics: Record<string, unknown> | null) {
  if (!metrics) return [] as { key: string; label: string; value: string }[];
  const preferred = [
    ["total", "Total NDRs"],
    ["needs_human", "Needs human"],
    ["waiting", "Waiting"],
    ["rescued", "Rescued"],
    ["rto", "RTO"],
    ["resolved", "Resolved"],
    ["opted_out", "Opted out"],
  ] as const;
  const out: { key: string; label: string; value: string }[] = [];
  for (const [key, label] of preferred) {
    if (key in metrics) {
      const n = asMetricNumber(metrics[key]);
      out.push({ key, label, value: n === null ? String(metrics[key]) : String(n) });
    }
  }
  for (const [key, value] of Object.entries(metrics)) {
    if (preferred.some((p) => p[0] === key)) continue;
    if (value && typeof value === "object") continue;
    const n = asMetricNumber(value);
    out.push({ key, label: key.replace(/_/g, " "), value: n === null ? String(value) : String(n) });
  }
  return out.slice(0, 8);
}

export default function OpsPage() {
  const [passwordInput, setPasswordInput] = useState("");
  const [password, setPasswordState] = useState("");
  const [authed, setAuthed] = useState(false);
  const [items, setItems] = useState<ConversationItem[]>([]);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Needs human");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const p = getPassword();
    if (p) {
      setPasswordState(p);
      setPasswordInput(p);
      setAuthed(true);
    }
  }, []);

  async function loadAll(pw: string) {
    setLoading(true);
    setMetricsLoading(true);
    setError(null);
    setMetricsError(null);
    try {
      const headers = { "x-ops-password": pw };
      const [convRes, metricsRes] = await Promise.all([
        fetch("/api/ops/conversations", { headers, cache: "no-store" }),
        fetch("/api/ops/metrics", { headers, cache: "no-store" }),
      ]);

      if (convRes.status === 401 || convRes.status === 403) {
        setAuthed(false);
        clearPassword();
        setError("Wrong password or access denied. Enter the ops password to continue.");
        setItems([]);
      } else {
        const convJson = (await convRes.json().catch(() => null)) as ConversationsResponse | null;
        if (!convRes.ok) throw new Error((convJson && convJson.error) || `Could not load conversations (${convRes.status})`);
        setItems(Array.isArray(convJson?.items) ? convJson!.items! : []);
        setAuthed(true);
        setPassword(pw);
        setPasswordState(pw);
      }

      if (metricsRes.status === 401 || metricsRes.status === 403) {
        setMetrics(null);
        setMetricsError("Metrics unavailable (unauthorized).");
      } else {
        const metricsJson = (await metricsRes.json().catch(() => null)) as MetricsResponse | null;
        if (!metricsRes.ok) {
          setMetricsError((metricsJson && metricsJson.error) || `Could not load metrics (${metricsRes.status})`);
        } else {
          setMetrics(metricsJson && metricsJson.metrics && typeof metricsJson.metrics === "object" ? metricsJson.metrics : null);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load ops data.");
    } finally {
      setLoading(false);
      setMetricsLoading(false);
    }
  }

  useEffect(() => {
    if (authed && password) {
      void loadAll(password);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { "Needs human": 0, Waiting: 0, Rescued: 0, RTO: 0, All: items.length };
    for (const item of items) {
      const label = statusLabel(item);
      if (label === "Needs human") c["Needs human"]++;
      if (label === "Waiting") c.Waiting++;
      if (label === "Rescued") c.Rescued++;
      if (label === "RTO") c.RTO++;
    }
    return c;
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => tabMatch(tab, item))
      .filter((item) => {
        if (!q) return true;
        const hay = [item.awb, item.brand, item.reason_code, item.language, item.state, item.status, item.why, item.last_reason, item.id]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const at = new Date(a.last_message_at || a.updated_at || a.created_at || 0).getTime();
        const bt = new Date(b.last_message_at || b.updated_at || b.created_at || 0).getTime();
        if (tab === "Needs human") return at - bt; // oldest first
        return bt - at;
      });
  }, [items, tab, query]);

  function onLogin(e: React.FormEvent) {
    e.preventDefault();
    const p = passwordInput.trim();
    if (!p) return;
    setPasswordState(p);
    setPassword(p);
    setAuthed(true);
    void loadAll(p);
  }

  function logout() {
    clearPassword();
    setPasswordState("");
    setPasswordInput("");
    setAuthed(false);
    setItems([]);
    setMetrics(null);
    setError(null);
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-accent">Ops Console</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">NDR rescue queue</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            See conversations that need help, review what happened, and take over safely.
          </p>
        </div>
        {authed && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadAll(password)}
              className="inline-flex min-h-11 items-center rounded-card border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-ink"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex min-h-11 items-center rounded-card border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-muted"
            >
              Sign out
            </button>
          </div>
        )}
      </div>

      {!authed && (
        <section className="mt-8 max-w-md rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Ops access</h2>
          <p className="mt-2 text-sm text-muted">Enter the ops password to view conversations and metrics.</p>
          <form onSubmit={onLogin} className="mt-4 space-y-3">
            <label htmlFor="ops-password" className="block text-sm font-medium text-ink">Password</label>
            <input
              id="ops-password"
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="min-h-11 w-full rounded-card border border-slate-300 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              autoComplete="current-password"
              placeholder="Enter ops password"
            />
            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
            <button
              type="submit"
              className="inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-sm font-medium text-white"
            >
              Open console
            </button>
          </form>
        </section>
      )}

      {authed && (
        <>
          <section className="mt-6" aria-label="Metrics">
            {metricsLoading && <p className="text-sm text-muted">Loading metrics...</p>}
            {!metricsLoading && metricsError && (
              <div className="rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{metricsError}</div>
            )}
            {!metricsLoading && !metricsError && metrics && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
                {metricEntries(metrics).map((m) => (
                  <div key={m.key} className="rounded-card border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">{m.label}</p>
                    <p className="mt-2 text-2xl font-semibold text-ink">{m.value}</p>
                  </div>
                ))}
                {metricEntries(metrics).length === 0 && (
                  <div className="col-span-full rounded-card border border-slate-200 bg-white p-4 text-sm text-muted">
                    No metrics available yet.
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="mt-6 rounded-card border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap gap-2" aria-label="Conversation filters">
                  {TABS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTab(t)}
                      className={`min-h-11 rounded-card px-3 py-2 text-sm font-medium border ${
                        tab === t ? "bg-accent text-white border-accent" : "bg-white text-ink border-slate-300"
                      }`}
                    >
                      {t} <span className={tab === t ? "text-white/80" : "text-muted"}>({counts[t]})</span>
                    </button>
                  ))}
                </div>
                <div className="w-full lg:max-w-xs">
                  <label htmlFor="ops-search" className="sr-only">Search conversations</label>
                  <input
                    id="ops-search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search AWB, brand, reason..."
                    className="min-h-11 w-full rounded-card border border-slate-300 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                  />
                </div>
              </div>
            </div>

            {loading && <div className="p-5 text-sm text-muted">Loading conversations...</div>}
            {!loading && error && authed && (
              <div className="p-5">
                <div className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
                  <p className="font-medium">Could not load conversations</p>
                  <p className="mt-1">{error}</p>
                  <button type="button" onClick={() => void loadAll(password)} className="mt-3 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-white">
                    Try again
                  </button>
                </div>
              </div>
            )}

            {!loading && !error && filtered.length === 0 && (
              <div className="p-8 text-center">
                <h2 className="text-base font-semibold text-ink">No conversations</h2>
                <p className="mt-2 text-sm text-muted">
                  {items.length === 0 ? "No NDR conversations found yet." : "No conversations match this filter."}
                </p>
              </div>
            )}

            {!loading && !error && filtered.length > 0 && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-3 font-medium">AWB</th>
                      <th className="px-4 py-3 font-medium">Brand</th>
                      <th className="px-4 py-3 font-medium">Reason</th>
                      <th className="px-4 py-3 font-medium">Language</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Why it needs you</th>
                      <th className="px-4 py-3 font-medium">Age</th>
                      <th className="px-4 py-3 font-medium">Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((item) => {
                      const label = statusLabel(item);
                      const why = item.why || item.last_reason || (label === "Needs human" ? "Needs human review" : "-");
                      return (
                        <tr key={item.id} className="align-top hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-ink">
                            <div>{item.awb || "-"}</div>
                            <div className="mt-1 text-[11px] font-normal text-muted">ID: {item.id.slice(0, 8)}</div>
                          </td>
                          <td className="px-4 py-3 text-muted">{item.brand || "-"}</td>
                          <td className="px-4 py-3 text-muted">{item.reason_code || "-"}</td>
                          <td className="px-4 py-3 text-muted">{item.language || "-"}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${statusTone(label)}`}>
                              {label}
                            </span>
                          </td>
                          <td className="max-w-xs px-4 py-3 text-muted">
                            <p className="line-clamp-3 break-words" title={why}>{why}</p>
                          </td>
                          <td className="px-4 py-3 text-muted" title={fmtDate(item.last_message_at || item.updated_at || item.created_at)}>
                            {fmtAge(item.last_message_at || item.updated_at || item.created_at)}
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/ops/${encodeURIComponent(item.id)}`}
                              className="inline-flex min-h-11 items-center rounded-card border border-slate-300 px-3 py-2 text-sm font-medium text-ink hover:border-accent hover:text-accent"
                            >
                              View
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
