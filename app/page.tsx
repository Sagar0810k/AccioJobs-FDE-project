import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-accent">Dellivery</p>
      <h1 className="mt-4 max-w-2xl text-4xl font-semibold tracking-tight text-ink">
        Save failed deliveries on chat
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-muted">
        Reach NDR customers within 30 minutes, confirm the next step, and write the outcome back to the TMS safely.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        <div className="rounded-card border border-slate-200 bg-surface p-5">
          <div className="text-sm font-medium text-accent">1. Reach</div>
          <p className="mt-2 text-sm text-muted">A failed attempt opens a chat in the customer&apos;s language.</p>
        </div>
        <div className="rounded-card border border-slate-200 bg-surface p-5">
          <div className="text-sm font-medium text-accent">2. Confirm</div>
          <p className="mt-2 text-sm text-muted">The customer picks a slot, fixes address, or switches to prepaid.</p>
        </div>
        <div className="rounded-card border border-slate-200 bg-surface p-5">
          <div className="text-sm font-medium text-accent">3. Rescue</div>
          <p className="mt-2 text-sm text-muted">We write the confirmed outcome to the TMS and show the desk why.</p>
        </div>
      </div>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link
          href="/demo"
          className="inline-flex min-h-11 items-center rounded-card bg-accent px-5 py-2 text-sm font-medium text-white"
        >
          Try as customer
        </Link>
        <Link
          href="/ops"
          className="inline-flex min-h-11 items-center rounded-card border border-slate-300 bg-surface px-5 py-2 text-sm font-medium text-ink"
        >
          Open ops console
        </Link>
      </div>

      <div className="mt-12 grid gap-4 md:grid-cols-3">
        <div className="rounded-card border border-slate-200 bg-surface p-5 text-sm">
          <p className="font-medium text-ink">Built now</p>
          <p className="mt-2 text-muted">Layer 1 skeleton + DB/health + Layer 2 TMS client (retries, 429 backoff, idempotency key support).</p>
        </div>
        <div className="rounded-card border border-slate-200 bg-surface p-5 text-sm">
          <p className="font-medium text-ink">Safety defaults</p>
          <p className="mt-2 text-muted">Rules first, confirm before write, no PII to LLM/logs, STOP opt-out, no false promises.</p>
        </div>
        <div className="rounded-card border border-slate-200 bg-surface p-5 text-sm">
          <p className="font-medium text-ink">System links</p>
          <p className="mt-2"><Link className="text-accent underline" href="/api/health">/api/health</Link></p>
          <p className="mt-1 text-muted">Demo/Ops placeholders are live while core flows are built layer-by-layer.</p>
        </div>
      </div>
    </main>
  );
}
