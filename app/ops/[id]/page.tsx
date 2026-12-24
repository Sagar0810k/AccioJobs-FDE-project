"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

type Message = { id?: string; sender?: string; body?: string; created_at?: string };
type EventItem = { id?: string; type?: string; created_at?: string; detail?: unknown; payload?: unknown };
type Conversation = {
  id?: string;
  awb?: string;
  state?: string;
  status?: string;
  reason_code?: string;
  language?: string;
  brand?: string;
  why?: string;
  last_reason?: string;
  needs_human?: boolean;
  mode?: string;
  [k: string]: unknown;
};
type Shipment = Record<string, unknown>;
type DetailResponse = {
  conversation?: Conversation;
  shipment?: Shipment | null;
  messages?: Message[];
  events?: EventItem[];
  error?: string;
};

function getPassword() {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem("ops_password") || "";
}
function setPassword(v: string) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem("ops_password", v);
}

function fmtDate(iso?: string | null) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString();
}

function fmtTime(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function isCustomer(sender?: string) {
  const s = (sender || "").toLowerCase();
  return s === "customer" || s === "user";
}
function senderLabel(sender?: string) {
  const s = (sender || "").toLowerCase();
  if (s === "customer" || s === "user") return "Customer";
  if (s === "desk" || s === "human" || s === "agent_human") return "Desk";
  if (s === "system") return "System";
  return "Agent";
}

function statusLabel(state?: string | null, needsHuman?: boolean | null) {
  const s = (state || "").toUpperCase();
  if (s === "HANDOFF" || s === "NEEDS_HUMAN" || needsHuman) return "Needs human";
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

function redactKey(key: string) {
  const k = key.toLowerCase();
  return k.includes("phone") || k.includes("mobile") || k.includes("email") || k.includes("address_line") || k === "name" || k.includes("customer_name");
}

function safeValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (redactKey(key)) return "[hidden]";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  try { return JSON.stringify(value); } catch { return "[unavailable]"; }
}

export default function OpsConversationPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === "string" ? params.id : "";
  const [password, setPasswordState] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [authed, setAuthed] = useState(false);
  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const p = getPassword();
    if (p) { setPasswordState(p); setPasswordInput(p); setAuthed(true); }
  }, []);

  async function load(pw: string) {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/ops/conversations/${encodeURIComponent(id)}`, {
        headers: { "x-ops-password": pw },
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        setAuthed(false);
        setError("Wrong password or access denied.");
        return;
      }
      const json = (await res.json().catch(() => null)) as DetailResponse | null;
      if (!res.ok) throw new Error((json && json.error) || `Could not load conversation (${res.status})`);
      setData(json);
      setAuthed(true);
      setPassword(pw);
      setPasswordState(pw);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load conversation.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authed && password && id) void load(password);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, id]);

  async function doAction(action: "takeover" | "release" | "messages") {
    if (!password || !id) return;
    setBusy(action);
    setActionErr(null);
    setActionMsg(null);
    try {
      const body = action === "messages" ? JSON.stringify({ text: draft.trim() }) : undefined;
      if (action === "messages" && !draft.trim()) {
        setActionErr("Type a message before sending.");
        return;
      }
      const res = await fetch(`/api/ops/conversations/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        headers: {
          "x-ops-password": password,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body,
      });
      const json = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) throw new Error((json && (json.error || json.message)) || `Action failed (${res.status})`);
      if (action === "takeover") setActionMsg("You have taken over. The bot is paused for this conversation.");
      if (action === "release") setActionMsg("Conversation released back to the bot.");
      if (action === "messages") { setActionMsg("Message sent."); setDraft(""); }
      await load(password);
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  function onLogin(e: FormEvent) {
    e.preventDefault();
    const p = passwordInput.trim();
    if (!p) return;
    setPasswordState(p);
    setPassword(p);
    setAuthed(true);
    void load(p);
  }

  const conversation = data?.conversation || null;
  const shipment = (data?.shipment && typeof data.shipment === "object") ? data.shipment : null;
  const messages = Array.isArray(data?.messages) ? data!.messages! : [];
  const events = Array.isArray(data?.events) ? data!.events! : [];
  const label = statusLabel((conversation?.state as string) || (conversation?.status as string) || null, Boolean(conversation?.needs_human));

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link href="/ops" className="text-sm font-medium text-accent underline">Back to queue</Link>
          <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-accent">Ops Console</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Conversation detail</h1>
          <p className="mt-2 text-sm text-muted break-all">ID: {id || "-"}</p>
        </div>
        {authed && (
          <button
            type="button"
            onClick={() => void load(password)}
            className="inline-flex min-h-11 items-center rounded-card border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-ink"
          >
            Refresh
          </button>
        )}
      </div>

      {!authed && (
        <section className="mt-8 max-w-md rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Ops access</h2>
          <p className="mt-2 text-sm text-muted">Enter the ops password to view this conversation.</p>
          <form onSubmit={onLogin} className="mt-4 space-y-3">
            <label htmlFor="ops-password" className="block text-sm font-medium text-ink">Password</label>
            <input
              id="ops-password"
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="min-h-11 w-full rounded-card border border-slate-300 px-3 py-2 text-sm"
              autoComplete="current-password"
            />
            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
            <button type="submit" className="inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-sm font-medium text-white">Open</button>
          </form>
        </section>
      )}

      {authed && loading && <div className="mt-8 text-sm text-muted">Loading conversation...</div>}

      {authed && !loading && error && (
        <div className="mt-8 rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
          <p className="font-medium">Could not load conversation</p>
          <p className="mt-1">{error}</p>
          <button type="button" onClick={() => void load(password)} className="mt-3 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-white">Try again</button>
        </div>
      )}

      {authed && !loading && !error && !data && (
        <div className="mt-8 rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">No conversation data</h2>
          <p className="mt-2 text-sm text-muted">This conversation could not be found or has no data yet.</p>
        </div>
      )}

      {authed && !loading && !error && data && (
        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <section className="rounded-card border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-ink">Messages</h2>
                <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${statusTone(label)}`}>{label}</span>
                {conversation?.awb ? <span className="text-xs text-muted">AWB: {String(conversation.awb)}</span> : null}
              </div>
              <p className="mt-2 text-sm text-muted">The customer and agent timeline for this NDR conversation.</p>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-4">
              {messages.length === 0 ? (
                <div className="rounded-card border border-slate-200 bg-slate-50 p-4 text-sm text-muted">No messages yet.</div>
              ) : (
                <ul className="space-y-3">
                  {messages.map((m, idx) => {
                    const mine = isCustomer(m.sender);
                    return (
                      <li key={m.id || `${m.created_at || "msg"}-${idx}`} className={`flex ${mine ? "justify-start" : "justify-end"}`}>
                        <div className={`max-w-[90%] sm:max-w-[80%]`}>
                          <p className={`mb-1 text-[11px] text-muted ${mine ? "text-left" : "text-right"}`}>
                            {senderLabel(m.sender)}
                          </p>
                          <div className={`rounded-bubble px-4 py-3 text-sm leading-relaxed border ${mine ? "bg-slate-50 border-slate-200 text-ink rounded-bl-md" : "bg-accent/10 border-accent/20 text-ink rounded-br-md"}`}>
                            <p className="whitespace-pre-wrap break-words">{m.body || ""}</p>
                          </div>
                          <p className={`mt-1 text-[11px] text-muted ${mine ? "text-left" : "text-right"}`}>{fmtTime(m.created_at)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="border-t border-slate-200 p-4">
              <h3 className="text-sm font-semibold text-ink">Takeover & reply</h3>
              <p className="mt-1 text-sm text-muted">Take over before sending a manual desk reply. Release when the bot can continue.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void doAction("takeover")}
                  disabled={busy !== null}
                  className="inline-flex min-h-11 items-center rounded-card bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {busy === "takeover" ? "Taking over..." : "Take over"}
                </button>
                <button
                  type="button"
                  onClick={() => void doAction("release")}
                  disabled={busy !== null}
                  className="inline-flex min-h-11 items-center rounded-card border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-ink disabled:opacity-50"
                >
                  {busy === "release" ? "Releasing..." : "Release to bot"}
                </button>
              </div>
              <form
                className="mt-4 space-y-2"
                onSubmit={(e) => { e.preventDefault(); void doAction("messages"); }}
              >
                <label htmlFor="desk-message" className="block text-sm font-medium text-ink">Send desk message</label>
                <textarea
                  id="desk-message"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={3}
                  placeholder="Type a clear, safe reply for the customer..."
                  className="min-h-11 w-full rounded-card border border-slate-300 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={busy !== null || draft.trim().length === 0}
                    className="inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {busy === "messages" ? "Sending..." : "Send message"}
                  </button>
                  <span className="text-xs text-muted">No promises about refunds/discounts/exact times.</span>
                </div>
              </form>
              {actionMsg && <p className="mt-3 text-sm text-green-700" role="status">{actionMsg}</p>}
              {actionErr && <p className="mt-3 text-sm text-red-700" role="alert">{actionErr}</p>}
            </div>
          </section>

          <div className="space-y-6">
            <section className="rounded-card border border-slate-200 bg-white p-4">
              <h2 className="text-base font-semibold text-ink">Shipment / conversation</h2>
              <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-muted">AWB</dt><dd className="font-medium text-ink break-words">{String(conversation?.awb || "-")}</dd></div>
                <div><dt className="text-muted">State</dt><dd className="font-medium text-ink break-words">{String(conversation?.state || conversation?.status || "-")}</dd></div>
                <div><dt className="text-muted">Reason</dt><dd className="font-medium text-ink break-words">{String(conversation?.reason_code || "-")}</dd></div>
                <div><dt className="text-muted">Language</dt><dd className="font-medium text-ink break-words">{String(conversation?.language || "-")}</dd></div>
                <div><dt className="text-muted">Brand</dt><dd className="font-medium text-ink break-words">{String(conversation?.brand || "-")}</dd></div>
                <div><dt className="text-muted">Mode</dt><dd className="font-medium text-ink break-words">{String(conversation?.mode || "-")}</dd></div>
              </dl>
              {conversation?.why || conversation?.last_reason ? (
                <div className="mt-4 rounded-card bg-slate-50 p-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">Why it needs you</p>
                  <p className="mt-1 text-sm text-ink break-words">{String(conversation?.why || conversation?.last_reason)}</p>
                </div>
              ) : null}

              <div className="mt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">Shipment details</p>
                {!shipment ? (
                  <p className="mt-2 text-sm text-muted">No shipment details available.</p>
                ) : (
                  <dl className="mt-2 space-y-2 text-sm">
                    {Object.entries(shipment)
                      .filter(([k]) => !redactKey(k))
                      .slice(0, 20)
                      .map(([k, v]) => (
                        <div key={k} className="flex gap-2 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                          <dt className="w-36 shrink-0 text-muted break-words">{k.replace(/_/g, " ")}</dt>
                          <dd className="min-w-0 text-ink break-words">{safeValue(k, v)}</dd>
                        </div>
                      ))}
                  </dl>
                )}
                <p className="mt-3 text-[11px] text-muted">Phone numbers and personal address details are hidden in this view.</p>
              </div>
            </section>

            <section className="rounded-card border border-slate-200 bg-white p-4">
              <h2 className="text-base font-semibold text-ink">Timeline / events</h2>
              {events.length === 0 ? (
                <p className="mt-3 text-sm text-muted">No events recorded yet.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {events.map((ev, idx) => (
                    <li key={ev.id || `${ev.created_at || "ev"}-${idx}`} className="border-l-2 border-slate-200 pl-3">
                      <p className="text-sm font-medium text-ink break-words">{ev.type || "event"}</p>
                      <p className="text-xs text-muted">{fmtDate(ev.created_at)}</p>
                      {ev.detail !== undefined && ev.detail !== null && (
                        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words text-[11px] text-muted">{safeValue("detail", ev.detail)}</pre>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
