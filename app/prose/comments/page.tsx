import type { Metadata } from "next";
import Link from "next/link";
import { bookComments, commentTotals, countLabel } from "../../../lib/comments";
import { requireManuscript } from "../../../lib/manuscript";

export const metadata: Metadata = { title: "Comments" };
export const dynamic = "force-dynamic";

export default async function CommentsPage() {
  const { data, filename, sourcePath } = await requireManuscript();
  const chapters = await bookComments(data, filename, sourcePath);
  const commented = chapters.filter(({ comments }) => comments.length);

  return (
    <>
      <Link className="back" href="/prose">← Prose</Link>
      <header className="page-heading">
        <h1>Your comments</h1>
        <p className="lede">{countLabel(commentTotals(chapters))}</p>
        <p className="muted">The %%comments%% in your chapter files. They are not counted as text and are only shown here and beside each chapter.</p>
      </header>
      <div className="stack">
        {!commented.length && <section className="panel"><p>No comments were found in the chapter text.</p></section>}
        {commented.map((chapter) => (
          <section key={chapter.id} className="panel">
            <h2><Link href={`/chapters/${chapter.id}`}>{chapter.number}. {chapter.title}</Link></h2>
            <p className="muted small">{countLabel(commentTotals([chapter]))}</p>
            <ol className="prose-items">
              {chapter.comments.map(({ text }, index) => <li key={index} className="comment-list">{text}</li>)}
            </ol>
          </section>
        ))}
      </div>
    </>
  );
}
