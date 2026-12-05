import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "OAuth App Setup Guides — for agent builders",
  description: "How long until your users can connect an app? Readiness, effort, approval wait and blockers for each provider's OAuth app — with evidence.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav className="nav"><Link href="/">OAuth Setup Guides</Link><span className="muted small">for agent builders</span></nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
