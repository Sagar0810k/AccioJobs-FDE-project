import Link from "next/link";
import { LiveStatus } from "@/components/live-status";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

const DOCKET_STEPS = [
  {
    title: "Failed attempt logged",
    detail: "Customer unreachable · Delhi",
    time: "09:42",
    tone: "signal",
  },
  {
    title: "Chat opens in Hinglish",
    detail: "One question: “Kal shaam delivery ho sakti hai?”",
    time: "09:44",
    tone: "ink",
  },
  {
    title: "Customer confirms",
    detail: "“Haan, kal shaam theek hai.” · slot parsed by rules",
    time: "09:47",
    tone: "ink",
  },
  {
    title: "TMS write-back",
    detail: "Reattempt · tomorrow evening · same idempotency key on retry",
    time: "09:47",
    tone: "ok",
  },
] as const;

const TONE_CLASS: Record<(typeof DOCKET_STEPS)[number]["tone"], string> = {
  signal: "bg-signal ring-amber-100",
  ink: "bg-ink ring-slate-100",
  ok: "bg-emerald-500 ring-emerald-100",
};

export default function Home() {
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader />

      <main>
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-route-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_88%)]"
          />
          <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pb-24 sm:pt-16">
            <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
              <div className="hero-rise">
                <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-soft shadow-soft">
                  <span className="h-1.5 w-1.5 rounded-full bg-signal" aria-hidden="true" />
                  Pilot live · rules-first NDR rescue
                </p>
                <h1 className="mt-6 max-w-xl text-balance font-display text-[2.65rem] leading-[1.03] tracking-[-0.02em] text-ink sm:text-6xl">
                  Save failed deliveries on chat.
                </h1>
                <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-soft">
                  Reach NDR customers in their language, confirm the next step, and write it back to
                  your TMS — only after a clear yes.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <Link
                    href="/demo"
                    className="inline-flex min-h-12 items-center justify-center rounded-card bg-accent px-5 py-3 text-sm font-semibold text-white shadow-soft transition-colors hover:bg-accent-dark"
                  >
                    Start a rescue demo
                  </Link>
                  <Link
                    href="/ops"
                    className="inline-flex min-h-12 items-center justify-center rounded-card border border-ink/15 bg-surface px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    Open ops console
                  </Link>
                </div>

                <LiveStatus className="mt-6" />

                <dl className="mt-9 grid max-w-xl grid-cols-1 gap-4 border-t border-line pt-6 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium text-muted">Languages</dt>
                    <dd className="mt-1 text-sm font-medium text-ink">English, Hindi, Tamil, Hinglish</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-muted">Confirmation</dt>
                    <dd className="mt-1 text-sm font-medium text-ink">One question per message</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-muted">TMS writes</dt>
                    <dd className="mt-1 text-sm font-medium text-ink">Only after an explicit yes</dd>
                  </div>
                </dl>
              </div>

              <aside className="hero-rise-late relative" aria-label="Example rescue docket">
                <div
                  aria-hidden="true"
                  className="absolute -inset-4 -z-10 rounded-[30px] bg-accent/10 blur-2xl"
                />
                <div className="overflow-hidden rounded-card border border-line bg-surface shadow-lift">
                  <div className="flex items-start justify-between gap-4 border-b border-dashed border-line px-5 py-4">
                    <div>
                      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                        Rescue docket
                      </p>
                      <p className="mt-1 font-mono text-sm font-semibold text-ink">
                        NDR-4821 · AWB ••7391
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                      Awaiting yes
                    </span>
                  </div>

                  <ol className="px-5 py-5">
                    {DOCKET_STEPS.map((step, index) => (
                      <li key={step.title} className="relative flex gap-3.5 pb-5 last:pb-0">
                        <div className="flex flex-col items-center">
                          <span
                            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${TONE_CLASS[step.tone]}`}
                            aria-hidden="true"
                          />
                          {index < DOCKET_STEPS.length - 1 && (
                            <span className="mt-1.5 w-px flex-1 bg-line" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="text-sm font-semibold text-ink">{step.title}</p>
                            <span className="shrink-0 font-mono text-[10px] text-muted">{step.time}</span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted">{step.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line bg-paper/70 px-5 py-3 text-[11px] text-muted">
                    <span>STOP opts out immediately</span>
                    <span className="font-mono text-ink-soft">Idempotency-Key: stable</span>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-20 border-t border-line bg-surface/65">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-accent">The rescue loop</p>
              <h2 className="mt-2 text-balance font-display text-3xl leading-tight tracking-[-0.01em] text-ink sm:text-4xl">
                One failed attempt. One clear path back.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted">
                The customer stays in a simple chat. The desk keeps the context. The TMS only receives
                outcomes the customer actually confirmed.
              </p>
            </div>

            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
              <li className="border-t-2 border-ink pt-5">
                <span className="font-mono text-xs font-medium text-accent">01</span>
                <h3 className="mt-2 text-lg font-semibold text-ink">Reach the customer</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  A failed-attempt NDR opens a tokenized chat in the customer&apos;s language:
                  English, Hindi, Tamil or Hinglish. No app install, no account.
                </p>
                <p className="mt-4 text-xs font-medium text-ink-soft">Contact target: within 30 minutes</p>
              </li>
              <li className="border-t-2 border-line pt-5">
                <span className="font-mono text-xs font-medium text-accent">02</span>
                <h3 className="mt-2 text-lg font-semibold text-ink">Confirm the next step</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  The customer picks a reattempt slot, fixes an address, switches to prepaid, asks for
                  RTO or opts out. Dates, yes/no, pincodes and STOP are handled by rules, not by model
                  guesses.
                </p>
                <p className="mt-4 text-xs font-medium text-ink-soft">One question per message</p>
              </li>
              <li className="border-t-2 border-line pt-5">
                <span className="font-mono text-xs font-medium text-accent">03</span>
                <h3 className="mt-2 text-lg font-semibold text-ink">Write back safely</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  A clear yes becomes a TMS write with a stable Idempotency-Key. Timeouts are treated
                  as unknown and retried with the same key, never as a failed write.
                </p>
                <p className="mt-4 text-xs font-medium text-ink-soft">Unclear cases go to the desk</p>
              </li>
            </ol>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
            <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
              <div>
                <p className="text-sm font-semibold text-accent">Safety by default</p>
                <h2 className="mt-2 text-balance font-display text-3xl leading-tight tracking-[-0.01em] text-ink sm:text-4xl">
                  The desk can always see why.
                </h2>
                <p className="mt-4 max-w-md text-base leading-relaxed text-muted">
                  Every decision is visible: what the customer said, what the rules understood, whether
                  the TMS write is pending, done or failed. Nothing hidden, nothing invented.
                </p>
                <Link
                  href="/ops"
                  className="mt-6 inline-flex min-h-11 items-center rounded-card border border-ink/15 bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent"
                >
                  Explore the ops console
                </Link>
              </div>

              <ul className="divide-y divide-line border-y border-line">
                <li className="grid gap-2 py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                  <h3 className="text-sm font-semibold text-ink">No PII to the model</h3>
                  <p className="text-sm leading-relaxed text-muted">
                    Names, phone numbers and addresses are masked before any model call and never
                    logged. If masking or schema validation fails, the model is not called.
                  </p>
                </li>
                <li className="grid gap-2 py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                  <h3 className="text-sm font-semibold text-ink">Idempotent outbox</h3>
                  <p className="text-sm leading-relaxed text-muted">
                    Intent and outbox are saved before the TMS call. Each retry reuses the same key,
                    and every write carries the conversation timeline with it.
                  </p>
                </li>
                <li className="grid gap-2 py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                  <h3 className="text-sm font-semibold text-ink">Human takeover</h3>
                  <p className="text-sm leading-relaxed text-muted">
                    Needs-human cases come first with messages, shipment context and events. Take over
                    to reply, release back to the bot, and keep STOP opt-out immediate and durable.
                  </p>
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 sm:pb-24">
          <div className="relative overflow-hidden rounded-card bg-ink">
            <div className="relative grid gap-8 px-6 py-10 sm:px-10 sm:py-12 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <p className="text-sm font-medium text-emerald-200">Pilot demo</p>
                <h2 className="mt-2 text-balance font-display text-3xl leading-tight text-white sm:text-4xl">
                  Watch one NDR become a confirmed outcome.
                </h2>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300">
                  Start with a sandbox AWB and TMS key, open the customer chat, then follow the case in
                  the ops console.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
                <Link
                  href="/demo"
                  className="inline-flex min-h-12 items-center justify-center rounded-card bg-surface px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-paper"
                >
                  Open demo launcher
                </Link>
                <Link
                  href="/ops"
                  className="inline-flex min-h-12 items-center justify-center rounded-card border border-white/25 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-surface/10"
                >
                  Open ops console
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
