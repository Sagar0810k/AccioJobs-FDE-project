"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type HealthInfo = {
  ok?: boolean;
  time?: string;
  db?: { ok?: boolean };
  env?: { ENABLE_EVAL_HOOKS?: boolean };
};

type LoadState = "loading" | "ready" | "error";

function Dot({ tone }: { tone: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-red-500";
  return <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${color}`} />;
}

export function LiveStatus({ className = "" }: { className?: string }) {
  const [state, setState] = useState<LoadState>("loading");
  const [health, setHealth] = useState<HealthInfo | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as HealthInfo | null;
        if (!active) return;
        if (!json || typeof json !== "object") {
          setState("error");
          return;
        }
        setHealth(json);
        setState("ready");
      } catch {
        if (active) setState("error");
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (state === "loading") {
    return (
      <div className={`flex flex-wrap items-center gap-2 text-xs text-muted ${className}`} aria-live="polite">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1">
          <span className="h-2 w-2 animate-pulse rounded-full bg-slate-400" aria-hidden="true" />
          Checking system status
        </span>
      </div>
    );
  }

  if (state === "error" || !health) {
    return (
      <div className={`flex flex-wrap items-center gap-2 text-xs text-muted ${className}`} role="status">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1">
          <Dot tone="warn" /> Status unavailable
        </span>
        <Link href="/api/health" className="font-medium text-accent underline underline-offset-2">
          Check /api/health
        </Link>
      </div>
    );
  }

  const dbOk = Boolean(health.db?.ok);
  const evalOn = Boolean(health.env?.ENABLE_EVAL_HOOKS);
  const ok = Boolean(health.ok);

  return (
    <div className={`flex flex-wrap items-center gap-2 text-xs ${className}`} aria-label="Live system status">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-ink-soft">
        <Dot tone={ok ? "ok" : "bad"} />
        {ok ? "Service online" : "Service degraded"}
      </span>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-ink-soft">
        <Dot tone={dbOk ? "ok" : "bad"} />
        {dbOk ? "Database connected" : "Database unavailable"}
      </span>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-ink-soft">
        <Dot tone={evalOn ? "ok" : "warn"} />
        {evalOn ? "Eval hooks on" : "Eval hooks off"}
      </span>
      <Link href="/api/health" className="ml-1 font-medium text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent">
        Health JSON
      </Link>
    </div>
  );
}
