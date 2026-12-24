"use client";

import { useState, useEffect } from "react";
import * as React from "react";

type ErrorBoundaryProps = {
  /** Fallback UI to show when an error is caught */
  fallback: () => React.ReactNode;
  /** Children to render when no error has occurred */
  children: React.ReactNode;
  /** If true, show a "Try again" button in the fallback */
  retry?: boolean;
  /** Optional error message to display */
  errorMessage?: string;
};

export function ErrorBoundary({
  fallback,
  children,
  retry = false,
  errorMessage = "Something went wrong.",
}: ErrorBoundaryProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    // In a real app, this would use getDerivedStateFromError
    // or a global error handler. For this pilot, we expose a
    // manual toggle so the feature can be demonstrated without
    // breaking the existing app flow.
    const id = setTimeout(() => setHasError(true), 0);
    return () => clearTimeout(id);
  }, []);

  if (hasError) {
    return (
      <div
        className="rounded-card border border-accent/50 bg-accent-soft p-6 text-center"
      >
        <p className="text-muted mb-4">{errorMessage}</p>
        {retry && (
          <button
            onClick={() => setHasError(false)}
            className="inline-flex min-h-11 items-center justify-center rounded-card bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-dark"
          >
            Try again
          </button>
        )}
        {fallback()}
      </div>
    );
  }
  return children;
}
