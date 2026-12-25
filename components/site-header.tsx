import Link from "next/link";
import { Brand } from "./brand";
import { DarkModeToggle } from "./dark-mode-toggle";

const NAV = [
  { href: "/#how-it-works", label: "How it works", accessKey: "h" },
  { href: "/demo", label: "Demo", accessKey: "d" },
  { href: "/ops", label: "Ops console", accessKey: "o" },
] as const;

export function SiteHeader() {
  return (
    <header
      className="sticky top-0 z-30 border-b border-line/80 bg-paper/90 backdrop-blur"
      aria-label="Main navigation"
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Brand />
          <nav aria-label="Primary" className="flex items-center gap-1 sm:gap-2">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`${item.accessKey === "h" ? "hidden sm:inline-flex" : "inline-flex"} min-h-10 items-center whitespace-nowrap rounded-card px-2.5 py-2 text-sm font-medium text-ink-soft transition-colors focus-visible:ring-2 focus-visible:ring-accent/20 hover:bg-surface hover:text-ink sm:px-3`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <DarkModeToggle />
        </div>
      </div>
    </header>
  );
}