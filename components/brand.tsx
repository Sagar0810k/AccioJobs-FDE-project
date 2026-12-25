import Link from "next/link";

export function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} role="img" aria-label="Dellivery">
      <rect width="32" height="32" rx="9" fill="#0B6B57" />
      <path
        d="M8.5 20.5h9a4.75 4.75 0 0 0 0-9.5H10"
        fill="none"
        stroke="#F4F5EF"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <circle cx="9" cy="20.5" r="2.1" fill="#E4A11B" />
    </svg>
  );
}

export function Brand({ href = "/", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-2.5 rounded-card py-1 focus-visible:outline-none">
      <BrandMark />
      <span className="flex items-baseline gap-2">
        <span className="text-[17px] font-semibold tracking-tight text-ink">Dellivery</span>
        {!compact && <span className="hidden text-[13px] font-medium text-muted sm:inline">NDR Rescue</span>}
      </span>
    </Link>
  );
}
