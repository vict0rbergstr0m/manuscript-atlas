import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { placeDescriptionSchema } from "../../lib/schema/map";
import { recordId } from "../../lib/schema/plotlines";
import { requireSession } from "../../lib/require-session";

const requestSchema = selectionSchema.extend({
  ...placeDescriptionSchema.shape,
  placeId: recordId,
});

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit places.", 403);
  const edit = requestSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Choose a place and enter a description.");
  const { placeId, description, visibleFromChapterId } = edit.data;
  return applyEdit(edit.data, { kind: "place-description", id: placeId, description, visibleFromChapterId });
}
