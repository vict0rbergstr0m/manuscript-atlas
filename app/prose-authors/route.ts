import { z } from "zod";
import { addComparison, detailsSchema, removeComparison } from "../../lib/comparisons";
import { editError, isSameOrigin } from "../../lib/edit-request";
import { isLocalHost } from "../../lib/local-host";
import { BookFileError, maxBookFile, measureBookFile } from "../../lib/prose/book-file";
import { requireSession } from "../../lib/require-session";

const refused = () => editError("Open the atlas at 127.0.0.1 on this computer to add books.", 403);

/** Measures an uploaded book in memory and keeps only its numbers and the typed details. */
export async function POST(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request) || !await isLocalHost()) return refused();
  const length = Number(request.headers.get("content-length"));
  if (!length || length > maxBookFile + 64 * 1024) return editError("The file is larger than 30 MB.", 413);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return editError("Choose a .txt, .md or .epub file.");
  const details = detailsSchema.safeParse(Object.fromEntries(
    ["title", "author", "birthYear", "deathYear", "publicationYear"].map((name) => [name, form.get(name) ?? ""])));
  if (!details.success) return editError("Enter a title and an author, and years as numbers.");
  try {
    const numbers = measureBookFile(file.name, Buffer.from(await file.arrayBuffer()));
    return Response.json({ id: await addComparison(details.data, numbers) });
  } catch (error) {
    if (error instanceof BookFileError) return editError(error.message);
    console.error("Could not add the book", error);
    return editError("The book could not be measured and saved.", 500);
  }
}

export async function DELETE(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request) || !await isLocalHost()) return refused();
  const body = z.object({ id: z.string() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return editError("Choose a book to remove.");
  await removeComparison(body.data.id);
  return Response.json({ removed: true });
}
