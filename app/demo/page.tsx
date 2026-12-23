export default function DemoPage() {
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-accent">Demo</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink">Coming in Layer 10</h1>
      <p className="mt-4 max-w-2xl text-muted">
        Demo tools will create a sandbox NDR, open a customer chat, simulate lost TMS responses, and trigger reminders.
      </p>
      <div className="mt-8 rounded-card border border-slate-200 bg-white p-5 text-sm text-muted">
        <p className="font-medium text-ink">Planned controls</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>Create NDR (reason + language) and open chat</li>
          <li>Chaos switch: lose next TMS response</li>
          <li>Send reminder now</li>
        </ul>
      </div>
    </main>
  );
}
