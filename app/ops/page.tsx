"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OpsHeader } from "@/components/ops-header";
import { OpsLoginCard } from "@/components/ops-login";
import {
  clearStoredOpsAuth,
  getStoredOpsAuth,
  loginOps,
  logoutOps,
  opsAuthHeaders,
  type OpsStoredAuth,
} from "@/lib/ui/ops-auth-client";
import { formatWaitingDuration, getWaitingAlert } from "@/lib/ops/waiting-alerts";
import {
  formatAge,
  formatFullDate,
  formatLanguage,
  humanizeCode,
  queueStatusDot,
  queueStatusLabel,
  queueStatusTone,
  type QueueStatus,
} from "@/lib/ui/format";

type ConversationItem = {
  id: string;
  awb?: string | null;
  brand?: string | null;
  reason_code?: string | null;
  language?: string | null;
  state?: string | null;
  status?: string | null;
  needs_human?: boolean | null;
  why?: string | null;
  last_reason?: string | null;
  handoff_reason?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  last_message_at?: string | null;
  contacted_at?: string | null;
  resolved_at?: string | null;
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

const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 0, label: "All" },
] as const;

function tabMatch(tab: Tab, label: QueueStatus) {
  if (tab === "All") return true;
  return label === tab;
}

function whyFor(item: ConversationItem): string {
  const label = queueStatusLabel(item);
  const raw = item.why || item.handoff_reason || item.last_reason;
  if (raw) return humanizeCode(raw);
  if (label === "Needs human") return "Needs human review";
  return "—";
}

function itemActivityIso(item: ConversationItem): string | null {
  return item.last_message_at || item.updated_at || item.contacted_at || item.created_at || null;
}

function asMetricNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) return Number(value);
  return 0;
}

function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total}m`;
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return mins ? `${hours}h ${mins}m` : `${hours}h`;
}

export default function OpsPage() {
  const [usernameInput, setUsernameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [auth, setAuth] = useState<OpsStoredAuth | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const authed = auth !== null;
  const [items, setItems] = useState<ConversationItem[]>([]);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Needs human");
  const [rangeDays, setRangeDays] = useState<number>(7);
  const [query, setQuery] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    const stored = getStoredOpsAuth();
    if (stored) setAuth(stored);
  }, []);

  const loadAll = useCallback(async (authArg: OpsStoredAuth, options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (silent && loadingRef.current) return;
    loadingRef.current = true;
    if (!silent) {
      setLoading(true);
      setMetricsLoading(true);
    }
    try {
      const headers = opsAuthHeaders(authArg);
      const [convRes, metricsRes] = await Promise.all([
        fetch("/api/ops/conversations?limit=100", { headers, cache: "no-store" }),
        fetch("/api/ops/metrics", { headers, cache: "no-store" }),
      ]);

      if (convRes.status === 401 || convRes.status === 403) {
        clearStoredOpsAuth();
        setAuth(null);
        setItems([]);
        setMetrics(null);
        setError("Session expired or access denied. Sign in again to continue.");
        return;
      }

      const convJson = (await convRes.json().catch(() => null)) as ConversationsResponse | null;
      if (!convRes.ok) {
        throw new Error((convJson && convJson.error) || `Could not load conversations (${convRes.status})`);
      }
      const all = Array.isArray(convJson?.items) ? [...convJson.items] : [];
      // ponytail: at most 500 rows; needs server-side tab filters beyond that.
      for (let cursor = convJson?.next_cursor, page = 1; cursor && page < 5; page++) {
        const more = await fetch(`/api/ops/conversations?limit=100&cursor=${encodeURIComponent(cursor)}`, { headers, cache: "no-store" });
        if (!more.ok) break;
        const json = (await more.json()) as ConversationsResponse;
        all.push(...(json.items ?? []));
        cursor = json.next_cursor;
      }
      setItems(all);
      setError(null);
      setLastUpdated(new Date());

      if (metricsRes.status === 401 || metricsRes.status === 403) {
        setMetricsError("Metrics unavailable (unauthorized).");
      } else {
        const metricsJson = (await metricsRes.json().catch(() => null)) as MetricsResponse | null;
        if (!metricsRes.ok) {
          setMetricsError((metricsJson && metricsJson.error) || `Could not load metrics (${metricsRes.status})`);
        } else {
          setMetrics(
            metricsJson && metricsJson.metrics && typeof metricsJson.metrics === "object"
              ? metricsJson.metrics
              : null,
          );
          setMetricsError(null);
        }
      }
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : "Could not load ops data.");
      }
    } finally {
      loadingRef.current = false;
      if (!silent) {
        setLoading(false);
        setMetricsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (auth) {
      void loadAll(auth);
    }
  }, [auth, loadAll]);

  useEffect(() => {
    if (!auth) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadAll(auth, { silent: true });
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [auth, loadAll]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { "Needs human": 0, Waiting: 0, Rescued: 0, RTO: 0, All: items.length };
    for (const item of items) {
      const label = queueStatusLabel(item);
      if (label === "Needs human") c["Needs human"] += 1;
      if (label === "Waiting") c.Waiting += 1;
      if (label === "Rescued") c.Rescued += 1;
      if (label === "RTO") c.RTO += 1;
    }
    return c;
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => tabMatch(tab, queueStatusLabel(item)))
      .filter((item) => {
        if (!q) return true;
        const hay = [
          item.awb,
          item.brand,
          item.reason_code,
          item.language,
          item.state,
          item.status,
          item.why,
          item.last_reason,
          item.handoff_reason,
          item.id,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const at = new Date(itemActivityIso(a) || 0).getTime();
        const bt = new Date(itemActivityIso(b) || 0).getTime();
        if (tab === "Needs human") return at - bt; // oldest waiting first
        return bt - at;
      });
  }, [items, tab, query]);

  const waitingAlerts = useMemo(() => {
    const now = lastUpdated ?? new Date();
    const map = new Map<string, NonNullable<ReturnType<typeof getWaitingAlert>>>();
    for (const item of filtered) {
      const alert = getWaitingAlert(item, now);
      if (alert) map.set(item.id, alert);
    }
    return map;
  }, [filtered, lastUpdated]);
  const urgentAlertCount = useMemo(
    () => Array.from(waitingAlerts.values()).filter((a) => a.level === "urgent").length,
    [waitingAlerts],
  );

  const metricCards = useMemo(() => {
    if (!metrics) return [];
    const n = (key: string) => asMetricNumber(metrics[key]);
    const tokensIn = n("token_input_sum");
    const tokensOut = n("token_output_sum");
    const tokensTotal = n("token_total_sum") || tokensIn + tokensOut;
    const cost = n("llm_cost_usd_sum");
    const pending = n("pending_handoff");
    const rescueRate = n("rescue_rate");
    const avgResRaw = metrics.avg_resolution_minutes;
    const avgRes =
      typeof avgResRaw === "number" && Number.isFinite(avgResRaw) ? avgResRaw : null;
    return [
      { key: "contacted", label: "Contacted", value: n("contacted").toLocaleString(), hint: "NDRs reached", tone: "plain" },
      { key: "resolved", label: "Resolved", value: n("resolved").toLocaleString(), hint: "Closed outcomes", tone: "plain" },
      { key: "rescued", label: "Rescued", value: n("rescued").toLocaleString(), hint: "TMS write confirmed", tone: "good" },
      {
        key: "rescue_rate",
        label: "Rescue rate",
        value: `${Math.round(rescueRate * 100)}%`,
        hint: "Rescued / contacted",
        tone: rescueRate > 0 ? "good" : "plain",
      },
      {
        key: "avg_resolution",
        label: "Avg resolution",
        value: avgRes === null ? "—" : formatMinutes(avgRes),
        hint: "Contacted to resolved",
        tone: "plain",
      },
      {
        key: "pending_handoff",
        label: "Needs desk",
        value: pending.toLocaleString(),
        hint: "Waiting for a human",
        tone: pending > 0 ? "warn" : "plain",
      },
      {
        key: "tokens",
        label: "Tokens",
        value: tokensTotal.toLocaleString(),
        hint: `${tokensIn.toLocaleString()} in / ${tokensOut.toLocaleString()} out`,
        tone: "plain",
      },
      {
        key: "cost",
        label: "LLM cost",
        value: cost > 0 ? `$${cost.toFixed(4)}` : "$0.00",
        hint: "Measured usage",
        tone: "plain",
      },
    ];
  }, [metrics]);

  const analytics = useMemo(() => {
    if (!metrics) return null;
    const dailyRaw = Array.isArray(metrics.daily) ? metrics.daily : [];
    const allDaily = dailyRaw
      .map((d) => {
        const r = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
        return {
          date: typeof r.date === "string" ? r.date : "",
          contacted: asMetricNumber(r.contacted),
          resolved: asMetricNumber(r.resolved),
          rescued: asMetricNumber(r.rescued),
        };
      })
      .filter((d) => d.date.length > 0);
    const daily = rangeDays ? allDaily.slice(-rangeDays) : allDaily;
    const outcomesRaw =
      metrics.outcomes && typeof metrics.outcomes === "object"
        ? (metrics.outcomes as Record<string, unknown>)
        : null;
    const outcomes = outcomesRaw
      ? [
          { key: "done", label: "Done", value: asMetricNumber(outcomesRaw.done), tone: "bg-emerald-500" },
          { key: "handoff", label: "Handoff", value: asMetricNumber(outcomesRaw.handoff), tone: "bg-red-400" },
          { key: "closed", label: "Closed", value: asMetricNumber(outcomesRaw.closed), tone: "bg-slate-400" },
          { key: "opted_out", label: "Opted out", value: asMetricNumber(outcomesRaw.opted_out), tone: "bg-sky-400" },
          { key: "other", label: "Other", value: asMetricNumber(outcomesRaw.other), tone: "bg-amber-400" },
        ]
      : [];
    if (daily.length === 0 && outcomes.length === 0) return null;
    const maxDaily = Math.max(
      1,
      ...daily.map((d) => Math.max(d.contacted, d.resolved, d.rescued)),
    );
    return { daily, outcomes, maxDaily };
  }, [metrics, rangeDays]);
  const rangeTitle = rangeDays ? `Last ${rangeDays} days` : "All days";

  async function onLogin(e: React.FormEvent) {
    e.preventDefault();
    const p = passwordInput;
    if (!p || signingIn) return;
    setError(null);
    setSigningIn(true);
    try {
      const result = await loginOps({ username: usernameInput, password: p });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const stored = getStoredOpsAuth();
      setAuth(stored ?? { kind: "password", password: p });
      setPasswordInput("");
    } finally {
      setSigningIn(false);
    }
  }

  async function onSignOut() {
    await logoutOps(auth);
    setAuth(null);
    setPasswordInput("");
    setItems([]);
    setMetrics(null);
    setError(null);
    setMetricsError(null);
    setLastUpdated(null);
  }

  function clearFilters() {
    setQuery("");
    setTab("All");
  }

  const updatedLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="min-h-screen bg-paper">
      <OpsHeader
        onRefresh={auth ? () => void loadAll(auth) : undefined}
        onSignOut={auth ? onSignOut : undefined}
        busy={loading}
      />

      {!authed ? (
        <main className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-route-grid opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]"
          />
          <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
            <OpsLoginCard
              title="Ops console"
              description="Review conversations that need a human, see why they paused, and take over safely. Sign in with your agent username, or use the shared ops password."
              usernameInput={usernameInput}
              onUsernameChange={setUsernameInput}
              passwordInput={passwordInput}
              onPasswordChange={setPasswordInput}
              onSubmit={onLogin}
              error={error}
              submitLabel="Open console"
              busy={signingIn}
            />
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-accent">Ops console</p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                Rescue queue
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
                Needs-human cases come first, oldest waiting at the top. Review the timeline, take over to
                reply, and release back to the bot when the desk is done.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              {updatedLabel && <span>Updated {updatedLabel}</span>}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Auto-refresh every 30s
              </span>
            </div>
          </div>

          <section className="mt-6" aria-label="Rescue metrics">
            {metricsLoading && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="rounded-card border border-line bg-surface p-4">
                    <div className="h-3 w-16 animate-pulse rounded bg-slate-200" />
                    <div className="mt-3 h-8 w-12 animate-pulse rounded bg-slate-200" />
                    <div className="mt-2 h-3 w-24 animate-pulse rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            )}
            {!metricsLoading && metricsError && (
              <div className="rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {metricsError}
              </div>
            )}
            {!metricsLoading && !metricsError && metricCards.length > 0 && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {metricCards.map((m) => (
                  <div
                    key={m.key}
                    className={`rounded-card border p-4 ${
                      m.tone === "good"
                        ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/40"
                        : m.tone === "warn"
                          ? "border-red-200 bg-red-50/60 dark:border-red-800 dark:bg-red-950/40"
                          : "border-line bg-surface"
                    }`}
                  >
                    <p className="text-xs font-medium text-muted">{m.label}</p>
                    <p className="mt-1.5 font-display text-3xl leading-none tracking-tight text-ink">
                      {m.value}
                    </p>
                    <p className="mt-2 text-[11px] leading-snug text-muted">{m.hint}</p>
                  </div>
                ))}
              </div>
            )}
            {!metricsLoading && !metricsError && metricCards.length === 0 && (
              <div className="rounded-card border border-line bg-surface px-4 py-3 text-sm text-muted">
                No metrics available yet.
              </div>
            )}
            {!metricsLoading && !metricsError && analytics && (
              <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
                {analytics.daily.length > 0 && (
                  <div className="rounded-card border border-line bg-surface p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-ink">{rangeTitle}</h2>
                      <div className="flex gap-1 rounded-lg bg-paper p-1" role="group" aria-label="Chart date range">
                        {RANGES.map((r) => (
                          <button
                            key={r.days}
                            type="button"
                            aria-pressed={rangeDays === r.days}
                            onClick={() => setRangeDays(r.days)}
                            className={`rounded-md px-2 py-1 text-xs ${rangeDays === r.days ? "bg-surface font-semibold text-ink shadow-card" : "text-muted"}`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-muted">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-sm bg-accent/70" aria-hidden="true" /> Contacted
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-sm bg-emerald-500" aria-hidden="true" /> Resolved
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-sm bg-amber-400" aria-hidden="true" /> Rescued
                        </span>
                      </div>
                    </div>
                    <div className="mt-4 flex items-end gap-2 overflow-x-auto" role="img" aria-label={`Daily contacted and resolved counts: ${rangeTitle}`}>
                      {analytics.daily.map((d) => (
                        <div key={d.date} className="flex min-w-8 flex-1 flex-col items-center gap-1.5">
                          <div className="flex h-16 items-end gap-0.5">
                            <div
                              className="w-1.5 rounded-t bg-accent/70 sm:w-2"
                              style={{ height: `${Math.max(3, (d.contacted / analytics.maxDaily) * 64)}px` }}
                              title={`${d.date}: ${d.contacted} contacted`}
                            />
                            <div
                              className="w-1.5 rounded-t bg-emerald-500 sm:w-2"
                              style={{ height: `${Math.max(3, (d.resolved / analytics.maxDaily) * 64)}px` }}
                              title={`${d.date}: ${d.resolved} resolved`}
                            />
                            <div
                              className="w-1.5 rounded-t bg-amber-400 sm:w-2"
                              style={{ height: `${Math.max(3, (d.rescued / analytics.maxDaily) * 64)}px` }}
                              title={`${d.date}: ${d.rescued} rescued`}
                            />
                          </div>
                          <span className="truncate text-[10px] text-muted">{d.date.slice(5)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {analytics.outcomes.length > 0 && (
                  <div className="rounded-card border border-line bg-surface p-4">
                    <h2 className="text-sm font-semibold text-ink">Outcomes</h2>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      {analytics.outcomes.map((o) => (
                        <div key={o.key} className="flex items-center justify-between gap-2">
                          <dt className="inline-flex items-center gap-1.5 text-xs text-muted">
                            <span className={`h-2 w-2 rounded-sm ${o.tone}`} aria-hidden="true" />
                            {o.label}
                          </dt>
                          <dd className="font-semibold text-ink">{o.value.toLocaleString()}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="mt-6 overflow-hidden rounded-card border border-line bg-surface shadow-card">
            <div className="border-b border-line p-4 sm:p-5">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                <div
                  className="flex gap-1 overflow-x-auto rounded-xl bg-paper p-1"
                  role="tablist"
                  aria-label="Conversation filters"
                >
                  {TABS.map((t) => {
                    const active = tab === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTab(t)}
                        className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                          active ? "bg-surface text-ink shadow-soft" : "text-muted hover:text-ink"
                        }`}
                      >
                        {t}
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                            active ? "bg-accent-soft text-accent" : "bg-surface/70 text-muted"
                          }`}
                        >
                          {counts[t]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full xl:max-w-xs">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    fill="none"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                  >
                    <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.6" />
                    <path d="m13.5 13.5 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                  <label htmlFor="ops-search" className="sr-only">
                    Search conversations
                  </label>
                  <input
                    id="ops-search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search AWB, brand, reason..."
                    className="min-h-11 w-full rounded-card border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                  />
                </div>
              </div>
            </div>

            {!loading && !error && waitingAlerts.size > 0 && (
              <div
                className={`border-b px-4 py-3 text-sm sm:px-5 ${
                  urgentAlertCount > 0
                    ? "border-red-200 bg-red-50 text-red-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
                role="status"
              >
                <p className="font-semibold">
                  {waitingAlerts.size} {waitingAlerts.size === 1 ? "case is" : "cases are"} waiting for a
                  human
                  {urgentAlertCount > 0 ? ` (${urgentAlertCount} urgent)` : ""}.
                </p>
                <p className="mt-0.5 text-xs opacity-80">
                  Alerts start after 30 minutes and become urgent after 2 hours. Oldest waiting cases are
                  at the top in Needs human.
                </p>
              </div>
            )}

            {loading && (
              <div className="space-y-3 p-5" aria-label="Loading conversations">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-4 rounded-card border border-line p-4">
                    <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
                    <div className="h-4 w-20 animate-pulse rounded bg-slate-100" />
                    <div className="ml-auto h-9 w-20 animate-pulse rounded bg-slate-100" />
                  </div>
                ))}
                <p className="sr-only">Loading conversations...</p>
              </div>
            )}

            {!loading && error && authed && (
              <div className="p-5">
                <div className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
                  <p className="font-semibold">Could not load conversations</p>
                  <p className="mt-1">{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (auth) void loadAll(auth);
                    }}
                    className="mt-3 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 font-medium text-white transition-colors hover:bg-accent-dark dark:text-gray-800"
                  >
                    Try again
                  </button>
                </div>
              </div>
            )}

            {!loading && !error && filtered.length === 0 && (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-paper text-lg" aria-hidden="true">
                  {items.length === 0 ? "📭" : "🔍"}
                </div>
                <h2 className="mt-4 text-base font-semibold text-ink">
                  {items.length === 0 ? "No conversations yet" : "No conversations in this view"}
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
                  {items.length === 0
                    ? "Start a rescue from the demo launcher or wait for a webhook/sync NDR to open the first case."
                    : "Try a different status filter or search term."}
                </p>
                {items.length === 0 ? (
                  <Link
                    href="/demo"
                    className="mt-5 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark"
                  >
                    Open demo launcher
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-5 inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    Show all conversations
                  </button>
                )}
              </div>
            )}

            {!loading && !error && filtered.length > 0 && (
              <div id="conversation-list">
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-line bg-paper/60 text-xs text-muted">
                      <tr>
                        <th className="px-5 py-3 font-medium">Case</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Why it needs you</th>
                        <th className="px-4 py-3 font-medium">Last activity</th>
                        <th className="px-5 py-3 text-right font-medium">
                          <span className="sr-only">Open</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/80">
                      {filtered.map((item) => {
                        const label = queueStatusLabel(item);
                        const activity = itemActivityIso(item);
                        const why = whyFor(item);
                        const alert = waitingAlerts.get(item.id);
                        return (
                          <tr key={item.id} className="align-top transition-colors hover:bg-paper/50">
                            <td className="px-5 py-4">
                              <Link
                                href={`/ops/${encodeURIComponent(item.id)}`}
                                className="font-mono text-sm font-semibold text-ink hover:text-accent"
                              >
                                {item.awb || "No AWB"}
                              </Link>
                              <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-muted">
                                {item.brand && <span>{item.brand}</span>}
                                <span>{formatLanguage(item.language)}</span>
                                <span>{humanizeCode(item.reason_code) || "No reason code"}</span>
                              </p>
                              <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                                Case {item.id.slice(0, 8)}
                              </p>
                            </td>
                            <td className="px-4 py-4">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${queueStatusTone(label)}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${queueStatusDot(label)}`} aria-hidden="true" />
                                {label}
                              </span>
                              {alert && (
                                <p className="mt-1.5">
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                      alert.level === "urgent"
                                        ? "border-red-300 bg-red-100 text-red-900"
                                        : "border-amber-300 bg-amber-100 text-amber-900"
                                    }`}
                                  >
                                    {alert.level === "urgent" ? "Urgent" : "Waiting"} ·{" "}
                                    {formatWaitingDuration(alert.waitingMs)}
                                  </span>
                                </p>
                              )}
                            </td>
                            <td className="max-w-xs px-4 py-4 text-ink-soft">
                              <p className="line-clamp-2 break-words text-sm" title={why}>
                                {why}
                              </p>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-sm text-muted" title={formatFullDate(activity)}>
                              {formatAge(activity)}
                            </td>
                            <td className="px-5 py-4 text-right">
                              <Link
                                href={`/ops/${encodeURIComponent(item.id)}`}
                                className="inline-flex min-h-10 items-center rounded-card border border-line bg-surface px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-accent/50 hover:text-accent"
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

                {/* Mobile cards */}
                <ul className="divide-y divide-line md:hidden">
                  {filtered.map((item) => {
                    const label = queueStatusLabel(item);
                    const activity = itemActivityIso(item);
                    const why = whyFor(item);
                    const alert = waitingAlerts.get(item.id);
                    return (
                      <li key={item.id} className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-mono text-sm font-semibold text-ink">
                              {item.awb || "No AWB"}
                            </p>
                            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-muted">
                              {item.brand && <span>{item.brand}</span>}
                              <span>{formatLanguage(item.language)}</span>
                              <span>{humanizeCode(item.reason_code) || "No reason code"}</span>
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            <span
                              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${queueStatusTone(label)}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${queueStatusDot(label)}`} aria-hidden="true" />
                              {label}
                            </span>
                            {alert && (
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                  alert.level === "urgent"
                                    ? "border-red-300 bg-red-100 text-red-900"
                                    : "border-amber-300 bg-amber-100 text-amber-900"
                                }`}
                              >
                                {alert.level === "urgent" ? "Urgent" : "Waiting"} ·{" "}
                                {formatWaitingDuration(alert.waitingMs)}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="mt-3 line-clamp-2 text-sm text-ink-soft">{why}</p>
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <span className="text-xs text-muted" title={formatFullDate(activity)}>
                            {formatAge(activity)}
                          </span>
                          <Link
                            href={`/ops/${encodeURIComponent(item.id)}`}
                            className="inline-flex min-h-10 items-center rounded-card border border-line bg-surface px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-accent/50 hover:text-accent"
                          >
                            View case
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
