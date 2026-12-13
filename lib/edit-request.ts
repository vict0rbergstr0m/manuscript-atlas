import "server-only";
import { z } from "zod";
import { activeManuscript } from "./manuscript";
import { ManuscriptEditError, saveManuscriptEdit, type ManuscriptChange } from "./manuscript-edits";
import { isLayered, projectRevision, readProjectFiles } from "./project-files";

export const selectionSchema = z.object({
  manuscript: z.string().min(1),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
});

export function editError(error: string, status = 400) {
  return Response.json({ error }, { status });
}

export function isSameOrigin(request: Request) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  // Behind a proxy that ends TLS, the request arrives as http and the proxy names the real protocol.
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(request.url).protocol.replace(":", "");
  return Boolean(host && origin === `${protocol}://${host}`);
}

export async function applyEdit(selection: z.infer<typeof selectionSchema>, change: ManuscriptChange) {
  const active = await activeManuscript();
  if ("error" in active || active.filename !== selection.manuscript) {
    return editError("The active manuscript changed. Reopen it and try again.", 409);
  }
  if (!active.sourcePath) return editError("Open a master JSON to make this edit.", 403);
  if (active.revision !== selection.revision) {
    return editError("The project files changed. Refresh the atlas and try again.", 409);
  }

  try {
    const id = await saveManuscriptEdit(active.sourcePath, selection.revision, change);
    // The page only learns the new revision when it reloads; the next edit may come sooner.
    const files = await readProjectFiles(active.sourcePath);
    const revision = projectRevision(files, isLayered(files, JSON.parse(files.master)));
    return Response.json({ saved: true, id, revision });
  } catch (error) {
    if (error instanceof ManuscriptEditError) return editError(error.message, 409);
    console.error("Could not save manuscript edit", error);
    return editError("The edit could not be saved. Check that the project files and their folder are writable.", 500);
  }
}
