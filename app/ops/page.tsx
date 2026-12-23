export default function OpsPage() {
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-accent">Ops Console</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink">Coming in Layer 9</h1>
      <p className="mt-4 max-w-2xl text-muted">
        This console will show the NDR queue, conversation timeline, takeover controls, and rescue metrics.
      </p>
      <div className="mt-8 rounded-card border border-slate-200 bg-white p-5 text-sm text-muted">
        <p className="font-medium text-ink">Planned views</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>Needs human / Waiting / Rescued / RTO / All filters</li>
          <li>Conversation + shipment + timeline</li>
          <li>Manual takeover and safe templated replies</li>
        </ul>
      </div>
    </main>
  );
}
