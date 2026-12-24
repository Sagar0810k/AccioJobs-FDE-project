import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        accent: {
          DEFAULT: "#0B6B57",
          dark: "#084D40",
          soft: "#E7F2EE",
        },
        bg: "#F4F5EF",
        paper: "#F4F5EF",
        surface: "#FFFFFF",
        ink: {
          DEFAULT: "#12231D",
          soft: "#33473F",
        },
        muted: "#5F6F67",
        line: "#DCE3DA",
        rescued: "#15803D",
        waiting: "#B45309",
        danger: "#B91C1C",
        closed: "#64748B",
        signal: "#E4A11B",
      },
      fontFamily: {
        sans: [
          "Inter",
          "\"Segoe UI\"",
          "system-ui",
          "-apple-system",
          "\"Noto Sans Devanagari\"",
          "\"Noto Sans Tamil\"",
          "sans-serif",
        ],
        display: [
          "\"Iowan Old Style\"",
          "\"Palatino Linotype\"",
          "Palatino",
          "Georgia",
          "\"Noto Serif Devanagari\"",
          "serif",
        ],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      borderRadius: {
        card: "14px",
        bubble: "18px",
      },
      boxShadow: {
        card: "0 1px 2px rgba(18,35,29,0.05), 0 18px 38px -28px rgba(18,35,29,0.35)",
        lift: "0 2px 4px rgba(18,35,29,0.05), 0 28px 60px -28px rgba(18,35,29,0.38)",
        soft: "0 1px 2px rgba(18,35,29,0.04)",
      },
    },
  },
  plugins: [],
};

export default config;