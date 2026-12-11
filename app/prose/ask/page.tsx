import type { Metadata } from "next";
import Link from "next/link";
import { triageOverview } from "../../../lib/prose-runs";
import { flagsInScope, triageCap, triageTypes } from "../../../lib/prose/triage";
import { runProject } from "../../updates/project";
import { Unavailable } from "../../updates/unavailable";
import { AskForms } from "./forms";

export const metadata: Metadata = { title: "Ask an AI about your prose" };
export const dynamic = "force-dynamic";

async function load(masterPath: string) {
  try {
    const { status, markdowns, book, dismissed, judged } = await triageOverview(masterPath);
    const types = triageTypes.map(({ id }) => id as string);
    const chapters = status.chapters.map((chapter, index) => {
      // Per kind of flag: how many are open, and how many of those have no verdict yet.
      const counts: Record<string, [open: number, fresh: number]> = {};
      for (const flag of flagsInScope(book, [chapter.id], types)) {
        if (dismissed.has(flag.key)) continue;
        const count = counts[flag.type] ??= [0, 0];
        count[0]++;
        if (!judged.has(flag.key)) count[1]++;
      }
      return { id: chapter.id, title: `${index + 1}. ${chapter.title}`, words: chapter.words, readable: markdowns.has(chapter.id), counts };
    });
    const references = status.setup.guidance.voiceReferenceChapterIds.filter((id) => markdowns.has(id));
    return { chapters, references, analysed: status.analysed || status.author.added.characters.length > 0 };
  } catch (error) {
    console.error("Could not prepare the prose forms", error);
    return null;
  }
}

export default async function AskPage({ searchParams }: PageProps<"/prose/ask">) {
  const query = await searchParams;
  const project = await runProject();
  const loaded = "masterPath" in project ? await load(project.masterPath!) : null;

  return (
    <>
      <Link className="back" href="/prose">← Prose</Link>
      <header className="page-heading">
        <h1>Ask an AI about your prose</h1>
        <p className="lede">Prepare a run, give its prompt to your AI, review what it says, then apply it. The app calls no AI itself and never edits your manuscript.</p>
      </header>
      {"message" in project ? <Unavailable reason={project.message!} />
        : !loaded ? <section className="panel"><p className="error">The project could not be read. Check Project settings and Updates.</p></section>
        : <AskForms filename={project.filename!} selected={typeof query.chapter === "string" ? query.chapter : undefined}
          cap={triageCap} types={triageTypes.map(({ id, label }) => ({ id, label }))} {...loaded} />}
    </>
  );
}
