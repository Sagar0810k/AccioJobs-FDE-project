"use client";

import { useState, useEffect } from "react";

type DarkModeToggleProps = {
  /** Optional className for the toggle button */
  className?: string;
};

export function DarkModeToggle({ className }: DarkModeToggleProps = {}) {
  // Check for saved preference or system preference, but only on client
  const [isDark, setIsDark] = useState<boolean>(() => {
    // Server-side: default to system preference (false for light mode)
    if (typeof window === "undefined") return false;
    const saved = localStorage.getItem("dellivery-dark-mode");
    if (saved) return saved === "true";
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
    setIsDark(!isDark);
    localStorage.setItem("dellivery-dark-mode", isDark ? "true" : "false");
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
          <path d="M20.285 21.285a4.5 4.5 0 0 1-6.364-6.365L12 15.255l-4.95-4.95a4.5 4.5 0 0 1-6.364-6.364l1.06-1.06a4.5 4.5 0 0 1 6.364 0l7.132 7.132a4.5 4.5 0 0 1 0 6.365z" />
          <path d="M13.5 2.5a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1zm-4 0a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1zm4.5 7.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm0 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" />
        </svg>
      ) : (
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M2 4.7a1.3 1.3 0 0 1 1.7.3l1.7 3.1a1.3 1.3 0 0 1-.3 1.7l-3.1-1.7a1.3 1.3 0 0 1-1.7.3L4.7 10H1a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3.3l.3-3.2a1.3 1.3 0 0 1 1.7-.3zM11 10a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm1.7 3.7a1.3 1.3 0 0 1 1.7.3l3.1 1.7a1.3 1.3 0 0 1-.3 1.7l-3.1-1.7a1.3 1.3 0 0 1-1.7-.3L14.7 14H17a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-3.3l-.3 3.2a1.3 1.3 0 0 1-1.7.3L11 18a1 1 0 0 1-1-1v-4z" />
        </svg>
      )}
    </button>
  );
}