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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-paper font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
