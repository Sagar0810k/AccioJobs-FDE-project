"use client";

import { useState, useEffect } from "react";

type DarkModeToggleProps = {
  /** Optional className for the toggle button */
  className?: string;
};

export function DarkModeToggle({ className }: DarkModeToggleProps = {}) {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const saved = localStorage.getItem("dellivery-dark-mode");
    // Accept only "true" — previous bug saved "false" when dark was ON
    if (saved === "true") return true;
    if (saved === "false") return false; // explicitly set light mode
    // No valid saved preference — check system preference
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    return prefersDark;
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDark]);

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
          <circle cx="12" cy="12" r="9" />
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
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="23" y1="12" x2="21" y2="12" />
        </svg>
      )}
    </button>
  );
}