import { z } from "zod";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { requireSession } from "../../lib/require-session";

const wordSchema = selectionSchema.extend({
  list: z.enum(["watch", "ignored"]),
  word: z.string().trim().min(1).max(80).regex(/^\P{Cc}*$/u),
  remove: z.boolean(),
});

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to change word lists.", 403);
  const edit = wordSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Enter a word or phrase of up to 80 characters.");
  const { list, word, remove } = edit.data;
  return applyEdit(edit.data, { kind: "words", list, word, remove });
}
