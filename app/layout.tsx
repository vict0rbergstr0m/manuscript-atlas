import type { Metadata } from "next";
import Link from "next/link";
import { activeManuscript } from "../lib/manuscript";
import { refreshProjectPrompts } from "../lib/project-prompts";
import { RememberProject } from "./manuscripts/remember-project";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Manuscript Atlas", template: "%s · Manuscript Atlas" },
  description: "A local notebook for manuscript analysis.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const manuscript = await activeManuscript();
  if ("data" in manuscript && manuscript.sourcePath) await refreshProjectPrompts(manuscript.sourcePath);

  return (
    <html lang="en">
      <body>
        {"data" in manuscript && manuscript.sourcePath && <RememberProject id={manuscript.filename} title={manuscript.data.title} />}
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
              <Link href="/places">Locations</Link>
              <Link href="/glossary">Glossary</Link>
              <Link href="/manuscripts">Open manuscript</Link>
            </nav>
          </div>
        </header>
        <main id="content" className="shell main">{children}</main>
        {"data" in manuscript && (
          <footer className="shell site-footer">{manuscript.data.title} · {manuscript.label}</footer>
        )}
      </body>
    </html>
  );
}
