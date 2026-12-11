import type { Metadata } from "next";
import Markdown from "react-markdown";
import { storyBible } from "../../lib/bible";
import { requireManuscript } from "../../lib/manuscript";
import { ThroughSelect } from "../story/parts";
import { BibleActions } from "./actions-bar";

export const metadata: Metadata = { title: "Story bible" };
export const dynamic = "force-dynamic";

export default async function BiblePage({ searchParams }: PageProps<"/bible">) {
  const [{ data }, query] = await Promise.all([requireManuscript(), searchParams]);
  const through = typeof query.through === "string" && data.chapters.some(({ id }) => id === query.through) ? query.through : undefined;
  const markdown = storyBible(data, through);
  const number = through ? data.chapters.findIndex(({ id }) => id === through) + 1 : undefined;
  const filename = `${data.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "story"}-bible${number ? `-through-${number}` : ""}.md`;
  const analysed = data.scenes.length > 0 || data.characters.length > 0;

  return (
    <>
      <header className="page-heading">
        <h1>Story bible</h1>
        <p className="lede">Gathered from your analysis and your edits. Choose a chapter to share it without spoilers.</p>
      </header>
      <div className="stack">
        <section className="panel" aria-label="Cutoff and export">
          <form className="story-filter" action="/bible">
            <ThroughSelect chapters={data.chapters} value={through} />
            <button type="submit">Show</button>
          </form>
          {through && <p className="muted small">Later chapters are left out. So are each character’s goal, pressure and latest state, which describe the whole book. Names, aliases and descriptions you wrote may still give things away.</p>}
          <BibleActions markdown={markdown} filename={filename} />
        </section>
        {!analysed && (
          <p className="panel muted">There is nothing to gather yet. A first analysis run (prepared on Updates) fills in characters, scenes and the rest.</p>
        )}
        <article className="panel bible-text" aria-label="Story bible">
          <Markdown skipHtml components={{ img: () => null, h1: "h2", h2: "h2", h3: "h3", a: "span" }}>{markdown}</Markdown>
        </article>
      </div>
    </>
  );
}
