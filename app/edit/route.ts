import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { editActionSchema } from "../../lib/schema/edit-actions";
import { requireSession } from "../../lib/require-session";

const requestSchema = selectionSchema.extend({ action: editActionSchema });

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit it.", 403);
  const edit = requestSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("That edit was not understood. Reload the page and try again.");
  return applyEdit(edit.data, { kind: "record", action: edit.data.action });
}
