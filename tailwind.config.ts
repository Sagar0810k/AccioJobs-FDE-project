import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        accent: "#0F766E",
        bg: "#F8FAFC",
        surface: "#FFFFFF",
        ink: "#0F172A",
        muted: "#475569",
        rescued: "#16A34A",
        waiting: "#D97706",
        danger: "#DC2626",
        closed: "#64748B",
      },
      borderRadius: {
        card: "8px",
        bubble: "16px",
      },
    },
  },
  plugins: [],
};

export default config;
