"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { BrandMark } from "@/components/brand";
import { DarkModeToggle } from "@/components/dark-mode-toggle";
import {
  chatSenderLabel,
  formatLanguage,
  formatTime,
  isCustomerSender,
  isDeskSender,
} from "@/lib/ui/format";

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

function statusInfo(state?: string) {
  const s = (state || "").toUpperCase();
  if (s === "OPTED_OUT") {
    return { label: "Opted out", dot: "bg-slate-400", note: "You have opted out. We will not message you again." };
  }
  if (s === "CLOSED") {
    return { label: "Closed", dot: "bg-slate-400", note: "This chat is closed." };
  }
  if (s === "DONE") {
    return { label: "Confirmed", dot: "bg-emerald-500", note: "Your delivery update is confirmed." };
  }
  if (s === "HANDOFF") {
    return { label: "With our team", dot: "bg-amber-500", note: "Our delivery team is reviewing this chat." };
  }
  if (s) {
    return { label: "Open", dot: "bg-accent", note: "Reply here to confirm the next delivery step." };
  }
  return { label: "Loading", dot: "bg-slate-300", note: "Loading your delivery update." };
}

function sendErrorFor(status: number, code?: string): string {
  if (status === 409 || code === "busy") {
    return "We are still processing your last message. Try again in a moment.";
  }
  if (status === 429 || code === "rate_limited") {
    return "Too many messages just now. Wait a moment and try again.";
  }
  if (status === 404) return "This chat link is no longer available.";
  return "Message not sent. Check your connection and try again.";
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
  const sendingRef = useRef(false);

  const lang = data?.language || "en";
  const closed = (data?.state || "").toUpperCase() === "CLOSED";
  const optedOut = (data?.state || "").toUpperCase() === "OPTED_OUT";
  const status = statusInfo(data?.state);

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
          if (!cancelled) {
            setNotFound(true);
            setLoading(false);
          }
          return;
        }
        const json = (await res.json().catch(() => null)) as ChatPayload | { error?: string } | null;
        if (!res.ok) {
          throw new Error("load_failed");
        }
        if (!cancelled && json && "messages" in json) {
          const payload = json as ChatPayload;
          setData(payload);
          setMessages(Array.isArray(payload.messages) ? payload.messages : []);
        }
      } catch {
        if (!cancelled) setError("We could not load this chat right now. Check your connection and try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Poll so that replies from the delivery team show up without a reload.
  useEffect(() => {
    if (!token || notFound) return;
    const interval = window.setInterval(async () => {
      if (sendingRef.current || document.hidden) return;
      try {
        const res = await fetch(`/api/chat/${encodeURIComponent(token)}`, { cache: "no-store" });
        if (!res.ok) return;
        const payload = (await res.json()) as ChatPayload;
        if (sendingRef.current || !Array.isArray(payload.messages)) return;
        setData(payload);
        setError(null);
        setMessages((prev) => [...payload.messages, ...prev.filter((m) => m.failed)]);
      } catch {
        // try again on the next tick
      }
    }, 5000);
    return () => window.clearInterval(interval);
  }, [token, notFound]);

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

    setMessages((prev) => {
      const existing = prev.find((m) => m.clientId === clientId);
      if (existing) {
        return prev.map((m) =>
          m.clientId === clientId ? { ...m, pending: true, failed: false, body: trimmed } : m,
        );
      }
      return [
        ...prev,
        {
          id: `local_${clientId}`,
          sender: "customer",
          body: trimmed,
          created_at: new Date().toISOString(),
          pending: true,
          failed: false,
          clientId,
        },
      ];
    });
    if (!retryClientId) setInput("");
    setSending(true);
    sendingRef.current = true;
    try {
      const res = await fetch(`/api/chat/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, client_id: clientId }),
      });
      const json = (await res.json().catch(() => null)) as SendPayload | null;
      if (!res.ok) {
        setSendError(sendErrorFor(res.status, json?.error));
        setMessages((prev) =>
          prev.map((m) => (m.clientId === clientId ? { ...m, pending: false, failed: true } : m)),
        );
        return;
      }
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.clientId === clientId ? { ...m, pending: false, failed: false } : m,
        );
        const replies = Array.isArray(json?.replies) ? json!.replies! : [];
        const replyMsgs: ChatMessage[] = replies
          .map((r, i) => ({
            id: `reply_${clientId}_${i}_${makeId()}`,
            sender: "agent",
            body: String(r?.text ?? ""),
            created_at: new Date().toISOString(),
          }))
          .filter((m) => m.body.length > 0);
        return [...next, ...replyMsgs];
      });
      if (json?.state) setData((d) => (d ? { ...d, state: json.state as string } : d));
    } catch {
      setSendError("Message not sent. Check your connection and try again.");
      setMessages((prev) =>
        prev.map((m) => (m.clientId === clientId ? { ...m, pending: false, failed: true } : m)),
      );
    } finally {
      setSending(false);
      sendingRef.current = false;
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

  const placeholder = useMemo(() => {
    if (optedOut) return "You have opted out";
    if (closed) return "This chat is closed";
    return "Type your reply...";
  }, [closed, optedOut]);

  return (
    <main className="flex h-[100dvh] min-h-screen flex-col bg-chat-grid text-ink" lang={lang}>
      <header className="z-20 shrink-0 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-tight text-ink">Dellivery</p>
              <h1 className="truncate text-xs text-muted">Delivery update</h1>
            </div>
          </div>
          <div className="flex items-center gap-1">
          <DarkModeToggle />
          <div className="flex flex-col items-end gap-1">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-soft">
              <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} aria-hidden="true" />
              {status.label}
            </span>
            {data?.language && (
              <span className="text-[11px] text-muted">{formatLanguage(data.language)}</span>
            )}
          </div>
          </div>
        </div>
        <div className="border-t border-line/70 bg-accent-soft/50">
          <p className="mx-auto w-full max-w-2xl px-4 py-2 text-xs leading-relaxed text-ink-soft sm:px-6">
            {status.note}
          </p>
        </div>
      </header>

      <div
        ref={listRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto"
        aria-live="polite"
        aria-label="Chat messages"
      >
        <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6">
          {loading && (
            <div className="space-y-5" aria-label="Loading messages">
              <div className="flex items-end gap-2.5">
                <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-slate-200" />
                <div className="h-20 w-3/4 animate-pulse rounded-bubble rounded-bl-md bg-slate-200/80" />
              </div>
              <div className="flex justify-end">
                <div className="h-12 w-1/2 animate-pulse rounded-bubble rounded-br-md bg-accent/15" />
              </div>
              <div className="flex items-end gap-2.5">
                <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-slate-200" />
                <div className="h-16 w-2/3 animate-pulse rounded-bubble rounded-bl-md bg-slate-200/80" />
              </div>
              <p className="sr-only">Loading chat...</p>
            </div>
          )}

          {!loading && notFound && (
            <div className="mx-auto mt-8 max-w-md rounded-card border border-line bg-surface p-6 text-center shadow-card">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-paper text-lg" aria-hidden="true">
                🔎
              </div>
              <h2 className="mt-4 text-lg font-semibold text-ink">Chat not found</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                This chat link is not available. Check the link from your delivery message or contact
                the delivery team for help.
              </p>
            </div>
          )}

          {!loading && !notFound && error && (
            <div className="mx-auto mt-8 max-w-md rounded-card border border-red-200 bg-surface p-6 shadow-card" role="alert">
              <h2 className="text-base font-semibold text-red-900">Could not load chat</h2>
              <p className="mt-2 text-sm leading-relaxed text-red-800">{error}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-card bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark"
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !notFound && !error && messages.length === 0 && (
            <div className="mx-auto mt-8 max-w-md rounded-card border border-line bg-surface p-6 text-center shadow-card">
              <h2 className="text-base font-semibold text-ink">No messages yet</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Your delivery chat will appear here. You can reply below with your preferred next step.
              </p>
            </div>
          )}

          {!loading && !notFound && !error && messages.length > 0 && (
            <ul className="space-y-4">
              {messages.map((m, idx) => {
                const mine = isCustomerSender(m.sender);
                const desk = isDeskSender(m.sender);
                const label = chatSenderLabel(m.sender);
                const prev = idx > 0 ? messages[idx - 1] : null;
                const showLabel = !prev || chatSenderLabel(prev.sender) !== label;
                return (
                  <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[88%] sm:max-w-[78%] ${mine ? "items-end" : "items-start"}`}>
                      {showLabel && (
                        <p className={`mb-1 text-[11px] font-medium text-muted ${mine ? "text-right" : "text-left"}`}>
                          {label}
                        </p>
                      )}
                      <div
                        className={`rounded-bubble px-4 py-3 text-[15px] leading-relaxed ${
                          mine
                            ? "rounded-br-md bg-accent text-white shadow-soft"
                            : desk
                              ? "rounded-bl-md border border-amber-200 bg-amber-50 text-ink shadow-soft"
                              : "rounded-bl-md border border-line bg-surface text-ink shadow-soft"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      </div>
                      <div className={`mt-1 flex flex-wrap items-center gap-2 text-[11px] ${mine ? "justify-end" : "justify-start"}`}>
                        <span className="text-muted">{formatTime(m.created_at)}</span>
                        {m.pending && <span className="text-amber-700">Sending...</span>}
                        {m.failed && !m.pending && <span className="text-red-700">Not sent</span>}
                        {m.failed && !m.pending && m.clientId && (
                          <button
                            type="button"
                            onClick={() => retry(m)}
                            className="font-medium text-accent underline underline-offset-2"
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
      </div>

      <footer className="z-20 shrink-0 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="mx-auto w-full max-w-2xl">
          {sendError && (
            <div className="mb-2 rounded-card border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="status">
              {sendError}
            </div>
          )}
          <form onSubmit={onSubmit}>
            <label htmlFor="chat-input" className="sr-only">
              Message
            </label>
            <div className="flex items-end gap-2 rounded-[22px] border border-line bg-surface p-1.5 shadow-soft focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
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
                placeholder={placeholder}
                enterKeyHint="send"
                className="max-h-36 min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 text-base leading-relaxed text-ink placeholder:text-slate-400 focus:outline-none sm:px-3"
                disabled={loading || notFound || !!error}
              />
              <button
                type="submit"
                disabled={loading || notFound || !!error || sending || input.trim().length === 0}
                className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-45"
              >
                {sending ? "Sending..." : "Send"}
              </button>
            </div>
          </form>
          <p className="mt-2 text-center text-[11px] leading-relaxed text-muted">
            Reply in English, हिंदी, Hinglish or தமிழ். Press Enter to send, Shift+Enter for a new line.
          </p>
        </div>
      </footer>
    </main>
  );
}
