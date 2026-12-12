import { z } from "zod";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { activeManuscript } from "../../lib/manuscript";
import { imageExtension } from "../../lib/manuscript-edits";
import { recordId } from "../../lib/schema/plotlines";
import { serveImage } from "../../lib/serve-image";
import { requireSession } from "../../lib/require-session";

const maxImageSize = 5 * 1024 * 1024;
const characterSchema = selectionSchema.extend({ character: recordId });
const lookSchema = characterSchema.extend({
  /** Null goes back to the automatic colour. */
  color: z.string().regex(/^#[0-9a-f]{6}$/).nullable().optional(),
  portrait: z.null().optional(),
});
const wrongImage = "Choose a PNG, JPEG, or WebP image.";
const tooLarge = "Choose an image smaller than 5 MB.";

export async function GET(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  const manuscript = await activeManuscript();
  const parameters = new URL(request.url).searchParams;
  if ("error" in manuscript || parameters.get("manuscript") !== manuscript.filename || !manuscript.sourcePath) {
    return new Response(null, { status: 404 });
  }
  // Only the portrait the project names for this character is served.
  const portrait = manuscript.data.looks?.[parameters.get("character") ?? ""]?.portrait;
  if (!portrait || parameters.get("image") !== portrait) return new Response(null, { status: 404 });
  return serveImage(manuscript.sourcePath, portrait);
}

export async function POST(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit characters.", 403);
  if (Number(request.headers.get("content-length")) > maxImageSize + 64 * 1024) return editError(tooLarge, 413);

  const form = await request.formData().catch(() => null);
  const target = characterSchema.safeParse({
    manuscript: form?.get("manuscript"), revision: form?.get("revision"), character: form?.get("character"),
  });
  const image = form?.get("image");
  if (!target.success || !(image instanceof File) || !image.size) return editError(wrongImage);
  if (image.size > maxImageSize) return editError(tooLarge, 413);

  // The file's own bytes decide what it is, whatever it is called.
  const bytes = Buffer.from(await image.arrayBuffer());
  const extension = imageExtension(bytes);
  if (!extension) return editError(wrongImage);
  return applyEdit(target.data, { kind: "portrait", id: target.data.character, bytes, extension });
}

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit characters.", 403);
  const edit = lookSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Choose a colour.");
  const { character, color, portrait } = edit.data;
  return applyEdit(edit.data, { kind: "look", id: character, color, portrait });
}
