import { FormEvent } from "react";
import { BrandMark } from "./brand";

type OpsLoginCardProps = {
  title: string;
  description: string;
  usernameInput: string;
  onUsernameChange: (value: string) => void;
  passwordInput: string;
  onPasswordChange: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  error: string | null;
  submitLabel: string;
  busy?: boolean;
};

export function OpsLoginCard({
  title,
  description,
  usernameInput,
  onUsernameChange,
  passwordInput,
  onPasswordChange,
  onSubmit,
  error,
  submitLabel,
  busy = false,
}: OpsLoginCardProps) {
  const disabled = busy || passwordInput.length === 0;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center py-12 sm:py-20">
      <div className="w-full rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <div>
            <p className="text-xs font-medium text-muted">Ops access</p>
            <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted">{description}</p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="ops-username" className="block text-sm font-medium text-ink">
              Agent username
            </label>
            <input
              id="ops-username"
              type="text"
              value={usernameInput}
              onChange={(e) => onUsernameChange(e.target.value)}
              className="mt-1.5 min-h-12 w-full rounded-card border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="e.g. priya (leave blank for shared password)"
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="ops-password" className="block text-sm font-medium text-ink">
              Password
            </label>
            <input
              id="ops-password"
              type="password"
              value={passwordInput}
              onChange={(e) => onPasswordChange(e.target.value)}
              className="mt-1.5 min-h-12 w-full rounded-card border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              autoComplete="current-password"
              placeholder="Enter your password"
            />
            <p className="mt-1.5 text-xs text-muted">
              Sign in with your agent username, or leave it blank for the shared ops password. Kept in
              this browser tab&apos;s session storage only. Sign out clears it.
            </p>
          </div>

          {error && (
            <div className="rounded-card border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={disabled}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-card bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Signing in..." : submitLabel}
          </button>
        </form>
      </div>
    </div>
  );
}
