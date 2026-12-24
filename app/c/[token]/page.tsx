"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

type ChatMessage = {
  id: string;
  sender: string;
  body: string;
  created_at: string;
  pending?: boolean;
  failed?: boolean;
  clientId?: string;
};

type ChatPayload = {
  conversation_id: string;
  state: string;
  messages: ChatMessage[];
  language?: string;
};

type SendPayload = {
  conversation_id?: string;
  state?: string;
  replies?: { text: string }[];
  error?: string;
  message?: string;
};

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `m_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function fmtTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function senderLabel(sender: string) {
  const s = sender.toLowerCase();
  if (s === "customer" || s === "user") return "You";
  if (s === "desk" || s === "human" || s === "agent_human") return "Delivery team";
  return "Dellivery";
}

function isCustomer(sender: string) {
  const s = sender.toLowerCase();
  return s === "customer" || s === "user";
}

export default function CustomerChatPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";
  const [data, setData] = useState<ChatPayload | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const shouldStickRef = useRef(true);
  const lastAttemptRef = useRef<{ clientId: string; text: string } | null>(null);

  const lang = data?.language || "en";
  const closed = (data?.state || "").toUpperCase() === "CLOSED";
  const optedOut = (data?.state || "").toUpperCase() === "OPTED_OUT";

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setNotFound(false);
      try {
        const res = await fetch(`/api/chat/${encodeURIComponent(token)}`, { cache: "no-store" });
        if (res.status === 404) {
          if (!cancelled) { setNotFound(true); setLoading(false); }
          return;
        }
        const json = (await res.json().catch(() => null)) as ChatPayload | { error?: string } | null;
        if (!res.ok) {
          throw new Error((json && "error" in json && json.error) || `Could not load chat (${res.status})`);
        }
        if (!cancelled && json && "messages" in json) {
          const payload = json as ChatPayload;
          setData(payload);
          setMessages(Array.isArray(payload.messages) ? payload.messages : []);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load chat.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [token]);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickRef.current = distance < 80;
  }

  useEffect(() => {
    if (shouldStickRef.current) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [messages.length, loading]);

  async function sendMessage(text: string, retryClientId?: string) {
    const trimmed = text.trim();
    if (!trimmed || sending || !token) return;
    setSendError(null);
    const clientId = retryClientId || makeId();
    lastAttemptRef.current = { clientId, text: trimmed };

    setMessages((prev) => {
      const existing = prev.find((m) => m.clientId === clientId);
      if (existing) {
        return prev.map((m) => m.clientId === clientId ? { ...m, pending: true, failed: false, body: trimmed } : m);
      }
      return [...prev, {
        id: `local_${clientId}`,
        sender: "customer",
        body: trimmed,
        created_at: new Date().toISOString(),
        pending: true,
        failed: false,
        clientId,
      }];
    });
    if (!retryClientId) setInput("");
    setSending(true);
    try {
      const res = await fetch(`/api/chat/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, client_id: clientId }),
      });
      const json = (await res.json().catch(() => null)) as SendPayload | null;
      if (!res.ok) {
        throw new Error((json && (json.error || json.message)) || `Send failed (${res.status})`);
      }
      setMessages((prev) => {
        const next = prev.map((m) => m.clientId === clientId ? { ...m, pending: false, failed: false } : m);
        const replies = Array.isArray(json?.replies) ? json!.replies! : [];
        const replyMsgs: ChatMessage[] = replies.map((r, i) => ({
          id: `reply_${clientId}_${i}_${makeId()}`,
          sender: "agent",
          body: String(r?.text ?? ""),
          created_at: new Date().toISOString(),
        })).filter((m) => m.body.length > 0);
        return [...next, ...replyMsgs];
      });
      if (json?.state) setData((d) => d ? { ...d, state: json.state as string } : d);
      lastAttemptRef.current = null;
    } catch (e) {
      setMessages((prev) => prev.map((m) => m.clientId === clientId ? { ...m, pending: false, failed: true } : m));
      setSendError(e instanceof Error ? e.message : "Message not sent.");
    } finally {
      setSending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function retry(msg: ChatMessage) {
    if (!msg.clientId) return;
    void sendMessage(msg.body, msg.clientId);
  }

  const headerNote = useMemo(() => {
    if (optedOut) return "You have opted out. Reply START if you want help again.";
    if (closed) return "This chat is closed.";
    return "Reply here to confirm the next delivery step.";
  }, [optedOut, closed]);

  return (
    <main className="min-h-screen bg-bg text-ink" lang={lang}>
      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">Dellivery</p>
          <h1 className="mt-1 text-lg font-semibold text-ink">Delivery update</h1>
          <p className="mt-1 text-sm text-muted">{headerNote}</p>
        </header>

        <div
          ref={listRef}
          onScroll={onScroll}
          className="flex-1 overflow-y-auto px-4 py-4"
          aria-live="polite"
          aria-label="Chat messages"
        >
          {loading && (
            <div className="space-y-3" aria-label="Loading messages">
              <div className="h-16 w-3/4 animate-pulse rounded-bubble bg-slate-200" />
              <div className="ml-auto h-12 w-2/3 animate-pulse rounded-bubble bg-slate-200" />
              <div className="h-14 w-2/3 animate-pulse rounded-bubble bg-slate-200" />
              <p className="text-sm text-muted">Loading chat...</p>
            </div>
          )}

          {!loading && notFound && (
            <div className="rounded-card border border-slate-200 bg-white p-5">
              <h2 className="text-base font-semibold text-ink">Chat not found</h2>
              <p className="mt-2 text-sm text-muted">
                This chat link is not available. Please check the link from your message or contact support.
              </p>
            </div>
          )}

          {!loading && !notFound && error && (
            <div className="rounded-card border border-red-200 bg-red-50 p-5" role="alert">
              <h2 className="text-base font-semibold text-red-800">Could not load chat</h2>
              <p className="mt-2 text-sm text-red-700">{error}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-4 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-sm font-medium text-white"
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !notFound && !error && messages.length === 0 && (
            <div className="rounded-card border border-slate-200 bg-white p-5">
              <h2 className="text-base font-semibold text-ink">No messages yet</h2>
              <p className="mt-2 text-sm text-muted">
                Your delivery chat will appear here. If you received a message, reply below.
              </p>
            </div>
          )}

          {!loading && !notFound && !error && messages.length > 0 && (
            <ul className="space-y-3">
              {messages.map((m) => {
                const mine = isCustomer(m.sender);
                return (
                  <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] sm:max-w-[75%] ${mine ? "items-end" : "items-start"}`}>
                      <p className={`mb-1 text-[11px] text-muted ${mine ? "text-right" : "text-left"}`}>
                        {senderLabel(m.sender)}
                      </p>
                      <div
                        className={`rounded-bubble px-4 py-3 text-[15px] leading-relaxed shadow-sm ${
                          mine
                            ? "bg-accent text-white rounded-br-md"
                            : "bg-white text-ink border border-slate-200 rounded-bl-md"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      </div>
                      <div className={`mt-1 flex items-center gap-2 text-[11px] ${mine ? "justify-end" : "justify-start"}`}>
                        <span className="text-muted">{fmtTime(m.created_at)}</span>
                        {m.pending && <span className="text-amber-700">Sending...</span>}
                        {m.failed && !m.pending && <span className="text-red-700">Not sent</span>}
                        {m.failed && !m.pending && m.clientId && (
                          <button
                            type="button"
                            onClick={() => retry(m)}
                            className="min-h-11 px-1 font-medium text-accent underline"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div ref={bottomRef} />
        </div>

        <footer className="sticky bottom-0 border-t border-slate-200 bg-white px-4 py-3">
          {sendError && (
            <p className="mb-2 text-sm text-red-700" role="status">{sendError}</p>
          )}
          {optedOut ? (
            <p className="mb-2 text-sm text-muted">You opted out. Send START to resume this chat.</p>
          ) : null}
          <form onSubmit={onSubmit} className="flex items-end gap-2">
            <label htmlFor="chat-input" className="sr-only">Message</label>
            <textarea
              id="chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              rows={1}
              placeholder="Type a message..."
              className="min-h-11 max-h-36 flex-1 resize-y rounded-card border border-slate-300 px-3 py-2 text-[16px] text-ink placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              disabled={loading || notFound || !!error}
            />
            <button
              type="submit"
              disabled={loading || notFound || !!error || sending || input.trim().length === 0}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-card bg-accent px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? "Sending..." : "Send"}
            </button>
          </form>
          <p className="mt-2 text-[11px] text-muted">Press Enter to send. Shift+Enter for a new line.</p>
        </footer>
      </div>
    </main>
  );
}
