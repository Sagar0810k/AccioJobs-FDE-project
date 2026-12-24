"use client";

import { useState, useEffect } from "react";

type ToastProps = {
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  duration?: number;
  className?: string;
};

export function Toast({ title, description, action, duration = 4000, className }: ToastProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(timer);
  }, [visible, duration]);

  return (
    <div
      className={`fixed top-4 right-4 z-50 rounded-2xl bg-accent-soft border border-accent/50 p-4 shadow-soft animate-slide-in-from-right-0 duration-300 ${className}`}
      role="alert"
      aria-live="polite"
      style={{ display: visible ? "block" : "none" }}
    >
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-xl bg-accent text-accent flex items-center justify-center flex-shrink-0">
          <svg
            className="w-4 h-4 text-accent-foreground"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </div>
        <div>
          <p className="font-medium text-accent">{title}</p>
          {description && <p className="text-muted text-sm">{description}</p>}
        </div>
      </div>
      {action && (
        <button
          onClick={action.onClick}
          className="ml-auto text-[10px] font-medium text-accent underline underline-offset-2 hover:underline"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
