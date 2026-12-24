import type { Metadata } from "next";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { DemoLauncher } from "./demo-launcher";

export const metadata: Metadata = {
  title: "Demo launcher",
  description: "Start a real sandbox NDR rescue conversation, open the customer chat and follow it in the ops console.",
};

export default function DemoPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <SiteHeader />
      <main className="flex-1">
        <DemoLauncher />
      </main>
      <SiteFooter />
    </div>
  );
}
