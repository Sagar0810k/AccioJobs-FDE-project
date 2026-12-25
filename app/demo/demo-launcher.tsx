"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { LiveStatus } from "@/components/live-status";

type StartResponse = {
  conversation_id?: string;
  chat_url?: string | null;
  messages?: { text?: string }[];
  ok?: boolean;
  error?: string;
};

type StartedConversation = {
  id: string;
  chatUrl: string | null;
  messages: string[];
};

const API_SNIPPET = `POST /api/eval/conversations
Content-Type: application/json

{
  "awb": "<sandbox-awb>",
  "tms_api_key": "<sandbox-tms-key>"
}

-> 200 {
  "conversation_id": "...",
  "chat_url": "/c/<token>",
  "messages": [{ "text": "..." }]
}`;

function friendlyError(status: number, code?: string): string {
  if (status === 401 || status === 403) return "This request is not authorized.";
  if (status === 404 || code === "not_found") {
    return "No open NDR matched that AWB, or eval hooks are disabled on this deployment. Check the AWB in the TMS sandbox and the status above.";
  }
  if (status === 400) return "Enter both an AWB and the tenant TMS API key.";
  if (status === 429 || code === "rate_limited") return "Too many demo starts from this network. Wait a minute and try again.";
  if (status >= 500) return "The server could not start the conversation. Check /api/health and try again.";
  return "Could not start the demo conversation. Check the details and try again.";
}

export function DemoLauncher() {
  const [awb, setAwb] = useState("");
  const [tmsKey, setTmsKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StartedConversation | null>(null);
  const [copied, setCopied] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const awbValue = awb.trim();
    const keyValue = tmsKey.trim();
    setError(null);
    setCopied(false);
    if (!awbValue || !keyValue) {
      setError("Enter both an AWB and the tenant TMS API key.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/eval/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ awb: awbValue, tms_api_key: keyValue }),
      });
      const json = (await res.json().catch(() => null)) as StartResponse | null;
      if (!res.ok) {
        setError(friendlyError(res.status, json?.error));
        return;
      }
      if (!json?.conversation_id) {
        setError("The server returned an unexpected response. Try again.");
        return;
      }
      setResult({
        id: json.conversation_id,
        chatUrl: typeof json.chat_url === "string" && json.chat_url.startsWith("/c/") ? json.chat_url : null,
        messages: Array.isArray(json.messages)
          ? json.messages.map((m) => String(m?.text ?? "")).filter(Boolean)
          : [],
      });
      // Do not keep the tenant key in component state once the conversation exists.
      setTmsKey("");
      setShowKey(false);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyChatLink() {
    if (!result?.chatUrl || typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${result.chatUrl}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setError("Could not copy automatically. Open the chat link and copy it from the address bar.");
    }
  }

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-route-grid opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_92%)]"
        />
        <div className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="text-sm font-semibold text-accent">Demo launcher</p>
          <h1 className="mt-2 max-w-2xl text-balance font-display text-4xl leading-tight tracking-[-0.02em] text-ink sm:text-5xl">
            Run a real rescue from the pilot.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-ink-soft">
            Use an AWB that has an open NDR in the TMS sandbox and its tenant API key. The app fetches
            the live NDR, creates or reloads the conversation, and gives you both the customer chat
            link and the ops view. No mock data.
          </p>
          <LiveStatus className="mt-6" />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="space-y-6">
            <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                    Step 01
                  </p>
                  <h2 className="mt-1 text-lg font-semibold text-ink">Start a sandbox conversation</h2>
                </div>
                <span className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-muted">
                  Eval hook
                </span>
              </div>

              <form onSubmit={onSubmit} className="space-y-5 px-5 py-6 sm:px-6">
                <div>
                  <label htmlFor="demo-awb" className="block text-sm font-medium text-ink">
                    AWB number
                  </label>
                  <input
                    id="demo-awb"
                    name="awb"
                    value={awb}
                    onChange={(e) => setAwb(e.target.value)}
                    placeholder="e.g. AWB123456"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={64}
                    className="mt-1.5 min-h-12 w-full rounded-card border border-line bg-surface px-3.5 py-2.5 font-mono text-sm text-ink placeholder:font-sans placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                  />
                  <p className="mt-1.5 text-xs text-muted">
                    Must match an open NDR returned by the TMS for this tenant key.
                  </p>
                </div>

                <div>
                  <label htmlFor="demo-key" className="block text-sm font-medium text-ink">
                    Tenant TMS API key
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="demo-key"
                      name="tms_api_key"
                      type={showKey ? "text" : "password"}
                      value={tmsKey}
                      onChange={(e) => setTmsKey(e.target.value)}
                      placeholder="Paste sandbox tenant key"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={256}
                      className="min-h-12 w-full rounded-card border border-line bg-surface px-3.5 py-2.5 pr-20 font-mono text-sm text-ink placeholder:font-sans placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute right-2 top-1/2 min-h-9 -translate-y-1/2 rounded-lg px-2.5 text-xs font-medium text-accent hover:bg-accent-soft"
                      aria-pressed={showKey}
                    >
                      {showKey ? "Hide" : "Show"}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">
                    Used only to load the NDR and stored encrypted for this conversation&apos;s TMS
                    writes. It is never printed or logged.
                  </p>
                </div>

                {error && (
                  <div className="rounded-card border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                    {error}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={busy || awb.trim().length === 0 || tmsKey.trim().length === 0}
                    className="inline-flex min-h-12 items-center justify-center rounded-card bg-accent px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? "Starting rescue..." : "Start rescue conversation"}
                  </button>
                  <p className="text-xs text-muted">
                    Requires <code className="rounded bg-paper px-1.5 py-0.5 font-mono">ENABLE_EVAL_HOOKS=true</code>.
                  </p>
                </div>
              </form>
            </section>

            {result && (
              <section
                className="overflow-hidden rounded-card border border-emerald-200 bg-surface shadow-card"
                aria-live="polite"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/70 px-5 py-4 sm:px-6">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-sm font-semibold text-white" aria-hidden="true">
                      ✓
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-emerald-950">Conversation ready</p>
                      <p className="font-mono text-[11px] text-emerald-800">ID {result.id}</p>
                    </div>
                  </div>
                  <span className="rounded-full border border-emerald-200 bg-surface px-2.5 py-1 text-xs font-medium text-emerald-800">
                    Step 02 · Reply as customer
                  </span>
                </div>

                <div className="space-y-5 px-5 py-5 sm:px-6">
                  {result.messages.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted">Opening message</p>
                      <ul className="mt-2 space-y-2">
                        {result.messages.map((text, i) => (
                          <li
                            key={`${i}-${text.slice(0, 12)}`}
                            className="max-w-xl whitespace-pre-wrap break-words rounded-bubble rounded-bl-md border border-line bg-paper/70 px-4 py-3 text-sm leading-relaxed text-ink"
                          >
                            {text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2.5">
                    {result.chatUrl ? (
                      <a
                        href={result.chatUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center justify-center rounded-card bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark"
                      >
                        Open customer chat
                      </a>
                    ) : (
                      <span className="inline-flex min-h-11 items-center rounded-card border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                        Chat link unavailable for this conversation
                      </span>
                    )}
                    <Link
                      href={`/ops/${encodeURIComponent(result.id)}`}
                      className="inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent"
                    >
                      Open in ops console
                    </Link>
                    {result.chatUrl && (
                      <button
                        type="button"
                        onClick={() => void copyChatLink()}
                        className="inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent"
                      >
                        {copied ? "Link copied" : "Copy chat link"}
                      </button>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    Reply as the customer in the chat window. Then open the case in the ops console to
                    see state changes, timeline events and takeover controls.
                  </p>
                </div>
              </section>
            )}
          </div>

          <aside className="space-y-6">
            <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
              <h2 className="text-base font-semibold text-ink">How the demo runs</h2>
              <ol className="mt-4 space-y-4">
                <li className="flex gap-3">
                  <span className="font-mono text-xs font-medium text-accent">01</span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Start with a real sandbox NDR</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted">
                      The backend verifies the key against the TMS, loads the current NDR for that AWB
                      and creates or reloads its conversation.
                    </p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-xs font-medium text-accent">02</span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Reply as the customer</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted">
                      Open the chat link and answer naturally. The bot asks one question at a time and
                      confirms before any TMS write.
                    </p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-xs font-medium text-accent">03</span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Watch the ops trail</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted">
                      The ops view shows the same messages, the shipment context, events and the
                      takeover/release controls. Sign in with the ops password.
                    </p>
                  </div>
                </li>
              </ol>
            </section>

            <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
              <h2 className="text-base font-semibold text-ink">Prefer curl?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                The same eval hook is available as a JSON API.
              </p>
              <pre className="mt-4 overflow-x-auto rounded-card bg-ink p-4 text-[11px] leading-relaxed text-slate-100">
                <code>{API_SNIPPET}</code>
              </pre>
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-medium text-accent">Send a customer reply by API</summary>
                <pre className="mt-3 overflow-x-auto rounded-card bg-ink p-4 text-[11px] leading-relaxed text-slate-100">
                  <code>{`POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{ "text": "Tomorrow evening" }`}</code>
                </pre>
              </details>
            </section>

            <section className="rounded-card border border-amber-200 bg-amber-50/80 p-5 text-sm text-amber-950">
              <h2 className="font-semibold">Before you demo</h2>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed">
                <li>Use sandbox credentials only; never paste a production tenant key here.</li>
                <li>
                  Ops console access uses the shared ops password, kept only in this browser tab&apos;s
                  session storage.
                </li>
                <li>
                  If the start button fails, check the live status above or open{" "}
                  <a className="font-medium underline underline-offset-2" href="/api/health">
                    /api/health
                  </a>
                  .
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </section>
    </>
  );
}
