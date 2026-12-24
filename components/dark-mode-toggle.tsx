"use client";

import { useState, useEffect } from "react";

type DarkModeToggleProps = {
  /** Optional className for the toggle button */
  className?: string;
};

export function DarkModeToggle({ className }: DarkModeToggleProps = {}) {
  // Check for saved preference or system preference, but only on client
  const [isDark, setIsDark] = useState<boolean>(() => {
    // Server-side: default to light mode
    if (typeof window === "undefined") return false;
    const saved = localStorage.getItem("dellivery-dark-mode");
    if (saved) return saved === "true";
    // Check system preference
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    return prefersDark;
  });

  // Apply the dark class to html element only on client
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDark]);

  // Persist preference when toggling
  const toggleDarkMode = () => {
    const newDark = !isDark;
    setIsDark(newDark);
    localStorage.setItem("dellivery-dark-mode", newDark ? "true" : "false");
  };

  return (
    <button
      onClick={toggleDarkMode}
      className={className}
      aria-pressed={isDark}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      style={{
        appearance: "none",
        border: "none",
        cursor: "pointer",
        padding: "8px 16px",
        borderRadius: "6px",
        fontFamily: "inherit",
        fontSize: "inherit",
        color: "inherit",
        background: "transparent",
        margin: 0,
      }}
    >
      {isDark ? (
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path
            d="M21.338 15.28l-2.845-2.845a6.97 6.97 0 0 0-1.968-5.981l.767-2.845a2.971 2.971 0 0 0-4.317 0L3.987 8.06a2.971 2.971 0 0 0-1.931 2.054l.766 2.845a6.97 6.97 0 0 0-1.968 5.98l-2.844 2.844a2.97 2.97 0 0 0 0 4.244l2.524 1.9l3.58-2.055L21.338 15.28z"
          />
        </svg>
      ) : (
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="5" />
          <path d="M12 1v6M8 12h5v5H12M12 1l4 4m4-4V8m-4 4V12m0 4h6m-6-6h6m2-4v2m4-4v2m-4-4h6m-6 4h6" />
        </svg>
      )}
    </button>
  );
}