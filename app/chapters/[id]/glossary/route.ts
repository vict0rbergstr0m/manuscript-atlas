import { chapterGlossary } from "../../../../lib/chapter-appearances";
import { readManuscriptChapter } from "../../../../lib/chapter-source";
import { activeManuscript } from "../../../../lib/manuscript";
import { requireSession } from "../../../../lib/require-session";

export async function GET(_request: Request, { params }: RouteContext<"/chapters/[id]/glossary">) {
  const denied = await requireSession();
  if (denied) return denied;
  const [{ id }, manuscript] = await Promise.all([params, activeManuscript()]);
  if ("error" in manuscript) return Response.json({ error: manuscript.error }, { status: 404 });
  const chapter = manuscript.data.chapters.find((entry) => entry.id === id);
  if (!chapter) return Response.json({ error: "Chapter unavailable." }, { status: 404 });
  const sources = await readManuscriptChapter(manuscript.filename, manuscript.sourcePath, chapter);
  return Response.json(chapterGlossary(manuscript.data, id, sources), { headers: { "Cache-Control": "private, no-store" } });
}
