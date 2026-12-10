import Link from "next/link";
import type { ChapterAppearances, ChapterGlossary } from "../lib/chapter-appearances";
import { ChapterGlossaryTerms, LoadChapterGlossary } from "./chapter-glossary";

function AppearanceLinks({ entries, empty }: { entries: ChapterAppearances["characters"]; empty: string }) {
  if (entries.length === 0) return <p className="muted">{empty}</p>;
  return <ul role="list">{entries.map(({ name, href }) => <li key={href}><Link href={href}>{name}</Link></li>)}</ul>;
}

export function ChapterAppearancesPanel({ appearances, chapterId, glossary }: {
  appearances: ChapterAppearances;
  chapterId: string;
  glossary?: ChapterGlossary;
}) {
  return (
    <section className="chapter-appearances" aria-label="Chapter appearances">
      <h3>Chapter appearances</h3>
      <div className="chapter-appearance-groups">
        <div><h4>Characters</h4><AppearanceLinks entries={appearances.characters} empty="No recorded characters." /></div>
        <div><h4>Locations</h4><AppearanceLinks entries={appearances.locations} empty="No recorded locations." /></div>
        <div>
          <h4>Glossary terms</h4>
          {glossary ? <ChapterGlossaryTerms glossary={glossary} /> : <LoadChapterGlossary key={chapterId} chapterId={chapterId} />}
        </div>
        <div>
          <h4>Plot threads</h4>
          {appearances.plots.length ? <ul className="chapter-appearance-plots" role="list">
            {appearances.plots.map(({ id, title, links }) => (
              <li key={id}><strong>{title}</strong><AppearanceLinks entries={links} empty="" /></li>
            ))}
          </ul> : <p className="muted">No plot beats recorded.</p>}
        </div>
      </div>
    </section>
  );
}
