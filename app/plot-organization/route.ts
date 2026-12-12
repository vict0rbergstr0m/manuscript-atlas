import { z } from "zod";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { recordId } from "../../lib/schema/plotlines";
import { requireSession } from "../../lib/require-session";

const organizationSchema = selectionSchema.extend({
  plotId: recordId,
  category: z.string().trim().max(80),
  characterIds: z.array(recordId),
});

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to organize plots.", 403);
  const edit = organizationSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Select a plotline and enter a category of up to 80 characters.");
  const { plotId, category, characterIds } = edit.data;
  return applyEdit(edit.data, { kind: "plot", id: plotId, category, characterIds });
}
