import type { Metadata } from "next";
import Link from "next/link";
import { title } from "../lib/manuscript";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Manuscript Atlas", template: "%s · Manuscript Atlas" },
  description: "A local notebook for manuscript analysis.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#content">Skip to content</a>
        <header className="site-header">
          <div className="shell header-inner">
            <Link href="/" className="brand" aria-label="Manuscript Atlas home">
              <span className="brand-icon" aria-hidden="true">MA</span>
              <span>Manuscript Atlas</span>
            </Link>
            <nav aria-label="Main navigation">
              <Link href="/">Manuscript</Link>
              <Link href="/characters">Characters</Link>
            </nav>
          </div>
        </header>
        <main id="content" className="shell main">{children}</main>
        <footer className="shell site-footer">{title}</footer>
      </body>
    </html>
  );
}
