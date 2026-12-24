import Link from "next/link";
import { Brand } from "./brand";

type OpsHeaderProps = {
  onRefresh?: () => void;
  onSignOut?: () => void;
  busy?: boolean;
};

export function OpsHeader({ onRefresh, onSignOut, busy = false }: OpsHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Brand compact />
          <span className="hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
          <Link
            href="/ops"
            className="hidden text-sm font-medium text-ink-soft transition-colors hover:text-ink sm:inline-flex"
          >
            Ops console
          </Link>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            href="/"
            className="hidden min-h-10 items-center rounded-card px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-white hover:text-ink md:inline-flex"
          >
            Home
          </Link>
          <Link
            href="/demo"
            className="hidden min-h-10 items-center rounded-card px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-white hover:text-ink md:inline-flex"
          >
            Demo
          </Link>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={busy}
              className="inline-flex min-h-10 items-center rounded-card border border-line bg-white px-3 py-2 text-sm font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-50"
            >
              {busy ? "Refreshing..." : "Refresh"}
            </button>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-10 items-center rounded-card px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-white hover:text-ink"
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
