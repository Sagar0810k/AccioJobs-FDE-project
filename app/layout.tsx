import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Dellivery NDR Rescue",
    template: "%s · Dellivery NDR Rescue",
  },
  description:
    "Rescue failed deliveries on chat: reach NDR customers in their language, confirm one next step, and write the outcome back to the TMS safely.",
  applicationName: "Dellivery NDR Rescue",
};

// Runs before first paint so dark users don't see a white flash.
const themeScript = `(function(){var s=null;try{s=localStorage.getItem("dellivery-dark-mode")}catch(e){}if(s==="true"||(s!=="false"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")})()`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen bg-paper font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
