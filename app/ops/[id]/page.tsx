"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { OpsHeader } from "@/components/ops-header";
import { OpsLoginCard } from "@/components/ops-login";
import { getCannedReplies } from "@/lib/ops/canned-replies";
import {
  clearStoredOpsAuth,
  getStoredOpsAuth,
  loginOps,
  logoutOps,
  opsAuthHeaders,
  type OpsStoredAuth,
} from "@/lib/ui/ops-auth-client";
import {
  eventAccent,
  eventLabel,
  formatDate,
  formatFullDate,
  formatLanguage,
  formatTime,
  humanizeCode,
  isCustomerSender,
  opsSenderLabel,
  queueStatusDot,
  queueStatusLabel,
  queueStatusTone,
} from "@/lib/ui/format";

type Message = {
  id?: number | string;
  sender?: string;
  body?: string;
  created_at?: string;
  meta?: Record<string, unknown> | null;
};

type EventItem = {
  id?: number | string;
  type?: string | null;
  created_at?: string;
  detail?: unknown;
};

type Conversation = {
  id?: string;
  public_token?: string;
  awb?: string | null;
  state?: string;
  status?: string;
  reason_code?: string | null;
  language?: string | null;
  brand?: string | null;
  why?: string | null;
  last_reason?: string | null;
  needs_human?: boolean | null;
  handoff_reason?: string | null;
  mode?: string;
  attempts?: number;
  contacted_at?: string | null;
  resolved_at?: string | null;
  last_inbound_at?: string | null;
  reminded_at?: string | null;
  [k: string]: unknown;
};

type Shipment = Record<string, unknown> | null;

type DetailResponse = {
  conversation?: Conversation;
  shipment?: Shipment;
  messages?: Message[];
  events?: EventItem[];
  error?: string;
};

type SummaryData = {
  summary: string;
  key_points?: string[];
  next_step?: string;
  model?: string;
};

const REDACTED_KEYS = ["phone", "mobile", "email", "address", "name"];

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  return REDACTED_KEYS.some((part) => k.includes(part));
}

function safeValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return "[unavailable]";
  }
}

function messageKind(m: Message): "customer" | "desk" | "bot" {
  if (isCustomerSender(m.sender)) return "customer";
  const metaSource = typeof m.meta?.source === "string" ? m.meta.source : "";
  if (metaSource === "ops_desk") return "desk";
  const s = (m.sender || "").toLowerCase();
  if (s === "desk" || s === "human" || s === "agent_human") return "desk";
  if (s === "agent") return "desk";
  return "bot";
}

function messageSenderLabel(m: Message): string {
  const kind = messageKind(m);
  if (kind === "customer") return opsSenderLabel(m.sender);
  if (kind === "desk") return "Desk";
  return "Agent";
}

function getLatestAiSummary(events: EventItem[]): SummaryData | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (!ev || ev.type !== "ai_summary") continue;
    const detail =
      ev.detail && typeof ev.detail === "object" ? (ev.detail as Record<string, unknown>) : null;
    if (!detail || typeof detail.summary !== "string" || !detail.summary) continue;
    return {
      summary: detail.summary,
      key_points: Array.isArray(detail.key_points)
        ? detail.key_points.filter((x): x is string => typeof x === "string")
        : [],
      next_step: typeof detail.next_step === "string" ? detail.next_step : undefined,
      model: typeof detail.model === "string" ? detail.model : undefined,
    };
  }
  return null;
}

export default function OpsConversationPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === "string" ? params.id : "";

  const [usernameInput, setUsernameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [auth, setAuth] = useState<OpsStoredAuth | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const authed = auth !== null;
  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [summaryData, setSummaryData] = useState<SummaryData | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredOpsAuth();
    if (stored) setAuth(stored);
  }, []);

  const load = useCallback(
    async (authArg: OpsStoredAuth, silent = false) => {
      if (!id) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await fetch(`/api/ops/conversations/${encodeURIComponent(id)}`, {
          headers: opsAuthHeaders(authArg),
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          clearStoredOpsAuth();
          setAuth(null);
          setPasswordInput("");
          setData(null);
          setError("Session expired or access denied. Sign in again to continue.");
          return;
        }
        const json = (await res.json().catch(() => null)) as DetailResponse | null;
        if (!res.ok) {
          throw new Error((json && json.error) || `Could not load conversation (${res.status})`);
        }
        setData(json);
        setLastUpdated(new Date());
        if (!silent) setError(null);
      } catch (e) {
        if (!silent) {
          setError(e instanceof Error ? e.message : "Could not load conversation.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (auth && id) void load(auth);
  }, [auth, id, load]);

  useEffect(() => {
    if (!auth || !id) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && !busy) {
        void load(auth, true);
      }
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [auth, id, busy, load]);

  async function doAction(action: "takeover" | "release" | "messages") {
    if (!auth || !id) return;
    setActionErr(null);
    setActionMsg(null);

    if (action === "messages") {
      const text = draft.trim();
      if (!text) {
        setActionErr("Type a message before sending.");
        return;
      }
      if (text.length > 2000) {
        setActionErr("Keep desk replies under 2000 characters.");
        return;
      }
      if (!isHuman || optedOut || closed) {
        setActionErr(
          optedOut || closed
            ? "This customer can no longer receive desk replies."
            : "Take over the conversation before sending a desk reply.",
        );
        return;
      }
    }

    setBusy(action);
    try {
      const body = action === "messages" ? JSON.stringify({ text: draft.trim() }) : undefined;
      const res = await fetch(`/api/ops/conversations/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        headers: {
          ...opsAuthHeaders(auth),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body,
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        message?: string;
        mode?: string;
        state?: string;
      } | null;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          clearStoredOpsAuth();
          setAuth(null);
          setPasswordInput("");
          setError("Session expired or access denied. Sign in again to continue.");
          return;
        }
        throw new Error((json && (json.error || json.message)) || `Action failed (${res.status})`);
      }
      if (action === "takeover") {
        setActionMsg("You have taken over. The bot is paused for this conversation.");
      } else if (action === "release") {
        setActionMsg("Conversation released back to the bot.");
      } else {
        setActionMsg("Desk reply sent to the customer.");
        setDraft("");
      }
      await load(auth, true);
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  async function generateSummary() {
    if (!auth || !id || summaryLoading) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await fetch(`/api/ops/conversations/${encodeURIComponent(id)}/summary`, {
        method: "POST",
        headers: opsAuthHeaders(auth),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        summary?: SummaryData;
        model?: string;
      } | null;
      if (res.status === 401 || res.status === 403) {
        clearStoredOpsAuth();
        setAuth(null);
        setPasswordInput("");
        setError("Session expired or access denied. Sign in again to continue.");
        return;
      }
      if (res.status === 404) {
        setSummaryError("AI summaries are turned off on this deployment.");
        return;
      }
      if (res.status === 503) {
        setSummaryError("The AI model is not configured or unavailable right now.");
        return;
      }
      if (!res.ok || !json?.summary) {
        setSummaryError("Could not generate a summary right now. Try again later.");
        return;
      }
      setSummaryData({ ...json.summary, model: json.model ?? json.summary.model });
      if (auth) void load(auth, true);
    } catch {
      setSummaryError("Could not generate a summary. Check your connection and try again.");
    } finally {
      setSummaryLoading(false);
    }
  }

  async function onLogin(e: FormEvent) {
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
    setData(null);
    setError(null);
    setActionMsg(null);
    setActionErr(null);
    setLastUpdated(null);
  }

  const conversation = data?.conversation || null;
  const shipment = data?.shipment && typeof data.shipment === "object" ? data.shipment : null;
  const messages = useMemo(() => (Array.isArray(data?.messages) ? data!.messages! : []), [data]);
  const events = useMemo(() => (Array.isArray(data?.events) ? data!.events! : []), [data]);
  const language = typeof conversation?.language === "string" ? conversation.language : null;
  const cannedReplies = useMemo(() => getCannedReplies(language), [language]);
  const latestStoredSummary = getLatestAiSummary(events);
  const shownSummary = summaryData ?? latestStoredSummary;

  const rawState = (conversation?.state || conversation?.status || "").toUpperCase();
  const statusLabel = queueStatusLabel({
    state: rawState,
    needs_human: Boolean(conversation?.needs_human),
  });
  const isHuman = (conversation?.mode || "").toLowerCase() === "human";
  const closed = rawState === "CLOSED";
  const optedOut = rawState === "OPTED_OUT";
  const replyBlocked = !isHuman || closed || optedOut;
  const chatHref =
    typeof conversation?.public_token === "string" && conversation.public_token
      ? `/c/${conversation.public_token}`
      : null;
  const brand =
    (typeof conversation?.brand === "string" && conversation.brand) ||
    (typeof shipment?.brand === "string" && shipment.brand) ||
    null;
  const reasonCode =
    (typeof conversation?.reason_code === "string" && conversation.reason_code) ||
    (typeof shipment?.reason_code === "string" && shipment.reason_code) ||
    null;
  const handoffReason = conversation?.handoff_reason || conversation?.why || conversation?.last_reason || null;

  const shipmentRows = useMemo(() => {
    if (!shipment) return [];
    const preferred = [
      "awb",
      "ndr_id",
      "brand",
      "reason_code",
      "attempt_no",
      "payment_mode",
      "cod_amount",
      "city",
      "pincode",
      "attempted_at",
    ];
    const keys = [
      ...preferred.filter((k) => k in shipment),
      ...Object.keys(shipment).filter((k) => !preferred.includes(k)),
    ];
    return keys
      .filter((k) => !isSensitiveKey(k))
      .filter((k) => shipment[k] !== null && shipment[k] !== undefined && shipment[k] !== "")
      .slice(0, 20)
      .map((k) => [k, shipment[k]] as const);
  }, [shipment]);

  const updatedLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="min-h-screen bg-paper">
      <OpsHeader
        onRefresh={auth ? () => void load(auth) : undefined}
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
              title="Conversation detail"
              description="Sign in with your agent username (or the shared ops password) to see the full conversation, shipment context and timeline, then take over or reply as the desk."
              usernameInput={usernameInput}
              onUsernameChange={setUsernameInput}
              passwordInput={passwordInput}
              onPasswordChange={setPasswordInput}
              onSubmit={onLogin}
              error={error}
              submitLabel="Open conversation"
              busy={signingIn}
            />
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Link
              href="/ops"
              className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-card text-sm font-medium text-accent transition-colors hover:text-accent-dark"
            >
              <span aria-hidden="true">←</span>
              Back to rescue queue
            </Link>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              {updatedLabel && <span>Updated {updatedLabel}</span>}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Auto-refresh every 20s
              </span>
            </div>
          </div>

          {loading && !data && (
            <div className="mt-6 space-y-4" aria-label="Loading conversation">
              <div className="h-36 animate-pulse rounded-card border border-line bg-surface" />
              <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
                <div className="h-[28rem] animate-pulse rounded-card border border-line bg-surface" />
                <div className="h-[28rem] animate-pulse rounded-card border border-line bg-surface" />
              </div>
              <p className="sr-only">Loading conversation...</p>
            </div>
          )}

          {!loading && error && (
            <div
              className="mt-6 rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800"
              role="alert"
            >
              <p className="font-semibold">Could not load conversation</p>
              <p className="mt-1">{error}</p>
              <button
                type="button"
                onClick={() => {
                  if (auth) void load(auth);
                }}
                className="mt-3 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 font-medium text-white transition-colors hover:bg-accent-dark"
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !error && !data && (
            <div className="mt-6 rounded-card border border-line bg-surface p-6">
              <h1 className="text-base font-semibold text-ink">Conversation not found</h1>
              <p className="mt-2 text-sm text-muted">
                This conversation could not be found. It may belong to another environment or the
                link may be incomplete.
              </p>
              <Link
                href="/ops"
                className="mt-4 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-dark"
              >
                Back to queue
              </Link>
            </div>
          )}

          {!loading && !error && data && (
            <>
              <section className="mt-5 overflow-hidden rounded-card border border-line bg-surface shadow-card">
                <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                        Rescue docket
                      </p>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${queueStatusTone(statusLabel)}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${queueStatusDot(statusLabel)}`}
                          aria-hidden="true"
                        />
                        {statusLabel}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-soft">
                        {isHuman ? "Desk in control" : "Bot handling"}
                      </span>
                    </div>
                    <h1 className="mt-2 break-words font-display text-3xl leading-tight tracking-[-0.01em] text-ink sm:text-4xl">
                      {conversation?.awb || "No AWB"}
                    </h1>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                      {brand && <span>{brand}</span>}
                      <span>{formatLanguage(conversation?.language)}</span>
                      {reasonCode && <span>{humanizeCode(reasonCode)}</span>}
                    </div>
                    <p className="mt-2 break-all font-mono text-[11px] text-slate-400">
                      Case {conversation?.id || id}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                    {chatHref && (
                      <a
                        href={chatHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent"
                      >
                        Open customer chat
                      </a>
                    )}
                    {isHuman ? (
                      <button
                        type="button"
                        onClick={() => void doAction("release")}
                        disabled={busy !== null}
                        className="inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy === "release" ? "Releasing..." : "Release to bot"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void doAction("takeover")}
                        disabled={busy !== null}
                        className="inline-flex min-h-11 items-center justify-center rounded-card bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark dark:text-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy === "takeover" ? "Taking over..." : "Take over"}
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className={`border-t px-5 py-3 text-xs leading-relaxed sm:px-6 ${
                    isHuman
                      ? "border-sky-100 bg-sky-50/70 text-sky-950"
                      : "border-line bg-paper/70 text-ink-soft"
                  }`}
                >
                  {isHuman
                    ? "Desk has control. The bot is paused for this conversation. Reply below as the desk, then release back to the bot when you are done."
                    : "The bot is handling this conversation. Take over to pause the bot and reply as the desk."}
                </div>
              </section>

              {(actionMsg || actionErr) && (
                <div
                  className={`mt-4 rounded-card border px-4 py-3 text-sm ${
                    actionErr
                      ? "border-red-200 bg-red-50 text-red-800"
                      : "border-emerald-200 bg-emerald-50 text-emerald-900"
                  }`}
                  role={actionErr ? "alert" : "status"}
                >
                  {actionErr || actionMsg}
                </div>
              )}

              <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
                <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
                    <div>
                      <h2 className="text-base font-semibold text-ink">Conversation</h2>
                      <p className="mt-0.5 text-xs text-muted">
                        Customer, bot and desk messages in order.
                      </p>
                    </div>
                    <span className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-muted">
                      {messages.length} {messages.length === 1 ? "message" : "messages"}
                    </span>
                  </div>

                  <div className="max-h-[58vh] overflow-y-auto bg-paper/35 p-4 sm:p-5">
                    {messages.length === 0 ? (
                      <div className="rounded-card border border-line bg-surface p-5 text-sm text-muted">
                        No messages yet. The opening message will appear here once the conversation
                        starts.
                      </div>
                    ) : (
                      <ul className="space-y-4">
                        {messages.map((m, idx) => {
                          const kind = messageKind(m);
                          const mine = kind === "customer";
                          const prevKind = idx > 0 ? messageKind(messages[idx - 1]!) : null;
                          const showLabel = prevKind !== kind;
                          return (
                            <li
                              key={m.id || `${m.created_at || "msg"}-${idx}`}
                              className={`flex ${mine ? "justify-start" : "justify-end"}`}
                            >
                              <div className="max-w-[92%] sm:max-w-[78%]">
                                {showLabel && (
                                  <p
                                    className={`mb-1 text-[11px] font-medium text-muted ${
                                      mine ? "text-left" : "text-right"
                                    }`}
                                  >
                                    {messageSenderLabel(m)}
                                  </p>
                                )}
                                <div
                                  className={`rounded-bubble border px-4 py-3 text-sm leading-relaxed shadow-soft ${
                                    kind === "customer"
                                      ? "rounded-bl-md border-line bg-surface text-ink"
                                      : kind === "desk"
                                        ? "rounded-br-md border-amber-200 bg-amber-50 text-ink"
                                        : "rounded-br-md border-accent/20 bg-accent-soft text-ink"
                                  }`}
                                >
                                  <p className="whitespace-pre-wrap break-words">{m.body || ""}</p>
                                </div>
                                <p
                                  className={`mt-1 text-[11px] text-muted ${
                                    mine ? "text-left" : "text-right"
                                  }`}
                                  title={formatFullDate(m.created_at)}
                                >
                                  {formatTime(m.created_at)}
                                  {kind === "desk" ? " · desk" : ""}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="border-t border-line p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="desk-message" className="text-sm font-semibold text-ink">
                        Reply as desk
                      </label>
                      <span className="text-[11px] text-muted">{draft.length}/2000</span>
                    </div>
                    {!replyBlocked && (
                      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Canned replies">
                        {cannedReplies.map((reply) => (
                          <button
                            key={reply.id}
                            type="button"
                            onClick={() => setDraft(reply.text)}
                            disabled={busy !== null}
                            title={reply.text}
                            className="inline-flex min-h-8 items-center rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {reply.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <textarea
                      id="desk-message"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={3}
                      maxLength={2000}
                      disabled={busy !== null || replyBlocked}
                      placeholder={
                        closed || optedOut
                          ? "This conversation is closed to desk replies."
                          : isHuman
                            ? "Type a clear, safe reply for the customer..."
                            : "Take over first to type a desk reply..."
                      }
                      className="mt-2 w-full resize-y rounded-card border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:bg-paper disabled:text-muted"
                    />
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs leading-relaxed text-muted">
                        {closed
                          ? "Closed conversations cannot receive desk replies."
                          : optedOut
                            ? "Customer opted out. STOP stays durable; desk replies are disabled."
                            : isHuman
                              ? "No promises about refunds, discounts or exact delivery times."
                              : "Take over first so the bot does not reply over the desk."}
                      </p>
                      <button
                        type="button"
                        onClick={() => void doAction("messages")}
                        disabled={
                          busy !== null || replyBlocked || draft.trim().length === 0 || draft.length > 2000
                        }
                        className="inline-flex min-h-11 items-center justify-center rounded-card bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark dark:text-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy === "messages" ? "Sending..." : "Send desk reply"}
                      </button>
                    </div>
                  </div>
                </section>

                <div className="space-y-6">
                  <section
                    className="rounded-card border border-line bg-surface p-5 shadow-card"
                    aria-label="AI summary"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-ink">AI summary</h2>
                      <button
                        type="button"
                        onClick={() => void generateSummary()}
                        disabled={summaryLoading || busy !== null}
                        className="inline-flex min-h-9 items-center rounded-card border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {summaryLoading ? "Summarizing..." : shownSummary ? "Regenerate" : "Generate"}
                      </button>
                    </div>
                    {summaryError && (
                      <p className="mt-2 text-xs leading-relaxed text-red-700" role="alert">
                        {summaryError}
                      </p>
                    )}
                    {shownSummary ? (
                      <div className="mt-3 space-y-2.5">
                        <p className="text-sm leading-relaxed text-ink-soft">{shownSummary.summary}</p>
                        {shownSummary.key_points && shownSummary.key_points.length > 0 && (
                          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-soft">
                            {shownSummary.key_points.map((point, idx) => (
                              <li key={idx}>{point}</li>
                            ))}
                          </ul>
                        )}
                        {shownSummary.next_step && (
                          <p className="rounded-card bg-paper/70 p-2.5 text-xs leading-relaxed text-ink-soft">
                            <span className="font-semibold text-ink">Next step: </span>
                            {shownSummary.next_step}
                          </p>
                        )}
                        <p className="text-[11px] leading-relaxed text-muted">
                          Generated from masked messages only. Check it before acting.
                        </p>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs leading-relaxed text-muted">
                        Summarize this conversation from masked messages. This feature is off unless AI
                        summaries are enabled on the deployment.
                      </p>
                    )}
                  </section>

                  {handoffReason && (
                    <section className="rounded-card border border-amber-200 bg-amber-50/80 p-5">
                      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-amber-800">
                        Why it needs you
                      </p>
                      <p className="mt-1.5 text-sm font-semibold leading-relaxed text-amber-950">
                        {humanizeCode(handoffReason)}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-amber-900/80">
                        Review the conversation before replying. If the next step is unclear, ask the
                        customer one question or hand off for manual review.
                      </p>
                    </section>
                  )}

                  <section className="rounded-card border border-line bg-surface p-5 shadow-card">
                    <h2 className="text-base font-semibold text-ink">Conversation facts</h2>
                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                      <div>
                        <dt className="text-xs text-muted">Status</dt>
                        <dd className="mt-0.5 font-medium text-ink">{statusLabel}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Mode</dt>
                        <dd className="mt-0.5 font-medium text-ink">
                          {isHuman ? "Human desk" : "Bot"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Language</dt>
                        <dd className="mt-0.5 font-medium text-ink">
                          {formatLanguage(conversation?.language)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Reason</dt>
                        <dd className="mt-0.5 break-words font-medium text-ink">
                          {humanizeCode(reasonCode) || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Brand</dt>
                        <dd className="mt-0.5 break-words font-medium text-ink">{brand || "—"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Attempts</dt>
                        <dd className="mt-0.5 font-medium text-ink">
                          {typeof conversation?.attempts === "number" ? conversation.attempts : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Contacted</dt>
                        <dd className="mt-0.5 font-medium text-ink">{formatDate(conversation?.contacted_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Resolved</dt>
                        <dd className="mt-0.5 font-medium text-ink">{formatDate(conversation?.resolved_at)}</dd>
                      </div>
                    </dl>
                    {handoffReason && (
                      <div className="mt-4 rounded-card bg-paper/70 p-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                          Handoff reason
                        </p>
                        <p className="mt-1 break-words text-sm text-ink-soft">
                          {humanizeCode(handoffReason)}
                        </p>
                      </div>
                    )}
                  </section>

                  <section className="rounded-card border border-line bg-surface p-5 shadow-card">
                    <h2 className="text-base font-semibold text-ink">Shipment context</h2>
                    {shipmentRows.length === 0 ? (
                      <p className="mt-3 text-sm text-muted">No shipment details available.</p>
                    ) : (
                      <dl className="mt-3 divide-y divide-line/70 text-sm">
                        {shipmentRows.map(([key, value]) => (
                          <div key={key} className="flex gap-3 py-2 first:pt-0 last:pb-0">
                            <dt className="w-32 shrink-0 break-words text-xs text-muted">
                              {humanizeCode(key)}
                            </dt>
                            <dd className="min-w-0 break-words text-ink">{safeValue(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    <p className="mt-3 text-[11px] leading-relaxed text-muted">
                      Phone numbers, emails and personal address details are hidden in this view.
                    </p>
                  </section>

                  <section className="rounded-card border border-line bg-surface p-5 shadow-card">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-ink">Timeline</h2>
                      <span className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-muted">
                        {events.length} {events.length === 1 ? "event" : "events"}
                      </span>
                    </div>
                    {events.length === 0 ? (
                      <p className="mt-3 text-sm text-muted">No events recorded yet.</p>
                    ) : (
                      <ol className="mt-4 space-y-3">
                        {events.map((ev, idx) => (
                          <li
                            key={ev.id || `${ev.created_at || "ev"}-${idx}`}
                            className={`rounded-card border px-3 py-2.5 ${eventAccent(ev.type)}`}
                          >
                            <div className="flex items-baseline justify-between gap-3">
                              <p className="break-words text-sm font-semibold">
                                {eventLabel(ev.type)}
                              </p>
                              <span
                                className="shrink-0 text-[11px] opacity-75"
                                title={formatFullDate(ev.created_at)}
                              >
                                {formatTime(ev.created_at)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] opacity-75">
                              {formatDate(ev.created_at)}
                            </p>
                            {ev.detail !== undefined && ev.detail !== null && (
                              <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed opacity-80">
                                {safeValue(ev.detail)}
                              </pre>
                            )}
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}
        </main>
      )}
    </div>
  );
}
