import Link from "next/link";
import { Brand } from "./brand";

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-2">
          <Brand compact />
          <p className="max-w-md text-xs leading-relaxed text-muted">
            Pilot build for NDR rescue on chat. Rules first, confirmation before every TMS write, and a
            human handoff when anything is unclear.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
          <Link className="hover:text-ink" href="/demo">
            Demo
          </Link>
          <Link className="hover:text-ink" href="/ops">
            Ops console
          </Link>
          <Link className="hover:text-ink" href="/api/health">
            Health
          </Link>
          <a
            className="hover:text-ink"
            href="https://github.com/Sagar0810k/AccioJobs-FDE-project"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
