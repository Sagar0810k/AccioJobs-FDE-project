import Link from "next/link";

export default function DemoPage() {
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-accent">Demo</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink">Pilot demo launcher</h1>
      <p className="mt-4 max-w-2xl text-muted">
        This pilot uses real API flows (no fake data). Use the eval hooks to create/start a sandbox
        NDR conversation, then open the customer chat and ops console.
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <section className="rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">1) Start a demo conversation (API)</h2>
          <p className="mt-2 text-sm text-muted">
            Call the eval start endpoint to create/load a conversation for an NDR. This requires
            <code className="mx-1 rounded bg-slate-100 px-1 py-0.5 text-xs">ENABLE_EVAL_HOOKS=true</code>
            on the server.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-card bg-slate-950 p-4 text-xs text-slate-100">
{`POST /api/eval/conversations
Content-Type: application/json

{
  "awb": "<sandbox-awb>",
  "tms_api_key": "<sandbox-tms-key>"
}`}
          </pre>
          <p className="mt-3 text-sm text-muted">
            The response includes the conversation/token details used by the chat flow. If you already
            have a chat token, open it directly at <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">/c/&lt;token&gt;</code>.
          </p>
        </section>

        <section className="rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">2) Send a customer message (API)</h2>
          <p className="mt-2 text-sm text-muted">
            You can simulate a customer reply through the eval message endpoint (or use the chat UI).
          </p>
          <pre className="mt-3 overflow-x-auto rounded-card bg-slate-950 p-4 text-xs text-slate-100">
{`POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{ "text": "Tomorrow evening" }`}
          </pre>
          <p className="mt-3 text-sm text-muted">
            The system confirms before writing outcomes to the TMS and records the result in the timeline.
          </p>
        </section>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <section className="rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Customer chat</h2>
          <p className="mt-2 text-sm text-muted">Open a customer chat link (token-based).</p>
          <p className="mt-3 text-sm text-muted">
            Example: <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">/c/&lt;token&gt;</code>
          </p>
        </section>

        <section className="rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Ops console</h2>
          <p className="mt-2 text-sm text-muted">Review queue, take over, and see why a case needs help.</p>
          <Link href="/ops" className="mt-4 inline-flex min-h-11 items-center rounded-card bg-accent px-4 py-2 text-sm font-medium text-white">
            Open ops console
          </Link>
        </section>

        <section className="rounded-card border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Health check</h2>
          <p className="mt-2 text-sm text-muted">Confirm the app and DB are reachable before demoing.</p>
          <Link href="/api/health" className="mt-4 inline-flex min-h-11 items-center rounded-card border border-slate-300 px-4 py-2 text-sm font-medium text-ink">
            View /api/health
          </Link>
        </section>
      </div>

      <div className="mt-6 rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-medium">Notes</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>No fake data is shown here. Conversations appear after real eval/start or webhook/sync flows.</li>
          <li>Ops console requires the ops password (sent as <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">x-ops-password</code>).</li>
          <li>If a flow is blocked, check <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">/api/health</code> and server logs (no PII).</li>
        </ul>
      </div>
    </main>
  );
}

