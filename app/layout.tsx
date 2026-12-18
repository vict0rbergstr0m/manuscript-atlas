import type { Metadata } from "next";
import { IM_Fell_English, IM_Fell_English_SC } from "next/font/google";
import Link from "next/link";
import { loginConfig } from "../lib/auth";
import { activeManuscript } from "../lib/manuscript";
import { signedIn } from "../lib/require-session";
import { RememberProject } from "./manuscripts/remember-project";
import { ReadButton } from "./reading";
import { PendingMark } from "./ui/pending-mark";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Manuscript Atlas", template: "%s · Manuscript Atlas" },
  description: "A local notebook for manuscript analysis.",
};

/** The map's lettering: IM Fell English (upright and italic) and its small capitals, self-hosted at build. Not preloaded: only the map uses them, and they load when its labels first draw. */
const fell = IM_Fell_English({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], display: "swap", preload: false, variable: "--map-serif" });
const fellSmallCaps = IM_Fell_English_SC({ weight: "400", subsets: ["latin"], display: "swap", preload: false, variable: "--map-serif-sc" });

/** Reading the book, looking things up, and running the project. */
const navigation: [string, [href: string, label: string][]][] = [
  ["Book", [["/", "Manuscript"], ["/story", "Story"], ["/prose", "Prose"], ["/map", "Map"]]],
  ["Reference", [["/characters", "Characters"], ["/places", "Locations"], ["/glossary", "Glossary"], ["/bible", "Bible"]]],
  ["Project", [["/updates", "Updates"], ["/manuscripts", "Open manuscript"]]],
];

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Signed out, the page shows nothing of the project: no menu, no title, and the project is not read.
  const inside = await signedIn();
  const manuscript = inside ? await activeManuscript() : { error: "" };

  return (
    <html lang="en" className={`${fell.variable} ${fellSmallCaps.variable}`}>
      <body>
        {"data" in manuscript && manuscript.sourcePath && <RememberProject id={manuscript.filename} title={manuscript.data.title} />}
        <a className="skip-link" href="#content">Skip to content</a>
        <header className="site-header">
          <div className="shell header-inner">
            <div className="header-start">
              <Link href="/" className="brand" aria-label="Manuscript Atlas home">
                <span className="brand-icon" aria-hidden="true">MA</span>
                <span>Manuscript Atlas</span>
              </Link>
              {"data" in manuscript && manuscript.data.chapters.length > 0 && (
                <ReadButton key={manuscript.filename} project={manuscript.filename} chapterIds={manuscript.data.chapters.map(({ id }) => id)} />
              )}
            </div>
            {inside && <nav className="site-nav" aria-label="Main navigation">
              {navigation.map(([group, links]) => (
                <ul key={group} aria-label={group}>
                  {links.map(([href, label]) => <li key={href}><Link href={href}>{label}<PendingMark /></Link></li>)}
                </ul>
              ))}
              {loginConfig().enabled && (
                <form method="post" action="/logout"><button type="submit" className="quiet-button">Sign out</button></form>
              )}
            </nav>}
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
