import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { chapterLines, listRuns, updateStatus } from "../../../lib/runs";
import { collapseSame, diffParagraphs } from "../../../lib/text-diff";
import { runProject } from "../project";
import { kindLabels, runDate } from "../run-labels";
import { Unavailable } from "../unavailable";

export const metadata: Metadata = { title: "Chapter changes" };
export const dynamic = "force-dynamic";

export default async function DiffPage({ searchParams }: PageProps<"/updates/diff">) {
  const query = await searchParams;
  const project = await runProject();
  if ("message" in project) return <Unavailable reason={project.message!} />;
  const masterPath = project.masterPath!;
  const [status, runs] = await Promise.all([updateStatus(masterPath), listRuns(masterPath)]);
  const chapter = status.chapters.find(({ id }) => id === query.chapter);
  if (!chapter) notFound();

  const versions = runs.filter(({ request }) => request.chapters.some(({ id, snapshots }) => id === chapter.id && snapshots.length));
  const known = (value: unknown) => value === "current" || versions.some(({ request }) => request.id === value)
    ? value as string : undefined;
  const from = known(query.from) ?? known(chapter.lastRun);
  const to = known(query.to) ?? "current";
  const [before, after] = from
    ? await Promise.all([chapterLines(masterPath, chapter.id, from), chapterLines(masterPath, chapter.id, to)])
    : [];
  const blocks = before && after ? diffParagraphs(before, after) : undefined;
  const label = (version: string) => {
    const run = versions.find(({ request }) => request.id === version);
    if (!run) return "The text now";
    return `${runDate(run.request.createdAt)}, ${kindLabels[run.request.kind].toLowerCase()}${version === chapter.lastRun ? " (last applied)" : ""}`;
  };
  const options = <>
    <option value="current">The text now</option>
    {versions.map(({ request }) => <option key={request.id} value={request.id}>{label(request.id)}</option>)}
  </>;

  return (
    <>
      <Link className="back" href="/updates">← Updates</Link>
      <header className="page-heading">
        <p className="eyebrow">Chapter changes</p>
        <h1>{chapter.title}</h1>
      </header>
      {!versions.length ? (
        <section className="panel"><p>No run has copied this chapter yet, so there is nothing to compare with.</p></section>
      ) : (
        <div className="stack">
          <form className="panel run-compare" method="get">
            <input type="hidden" name="chapter" value={chapter.id} />
            <label>From<select name="from" defaultValue={from ?? versions[0].request.id} key={from}>{options}</select></label>
            <label>To<select name="to" defaultValue={to} key={to}>{options}</select></label>
            <button type="submit">Compare</button>
          </form>
          <section className="panel" aria-label="Differences">
            {!from ? <p>The last applied analysis kept no copy of this chapter. Choose two versions above.</p>
              : !blocks ? <p>One of these versions cannot be read.</p>
              : blocks.every(({ type }) => type === "same") ? <p>{label(from)} and {label(to).toLowerCase()} read the same. Comments and spacing are not compared.</p>
              : (
                <div className="run-diff">
                  {collapseSame(blocks).map((block, index) => {
                    if (block.type === "skipped") return <p key={index} className="muted small">… {block.count} unchanged paragraph(s)</p>;
                    if (block.type === "changed") {
                      return <p key={index}>{block.parts.map((part, at) => part.type === "same" ? part.text
                        : part.type === "removed" ? <del key={at}>{part.text}</del> : <ins key={at}>{part.text}</ins>)}</p>;
                    }
                    return <p key={index}>{block.type === "removed" ? <del>{block.text}</del>
                      : block.type === "added" ? <ins>{block.text}</ins> : block.text}</p>;
                  })}
                </div>
              )}
          </section>
        </div>
      )}
    </>
  );
}
