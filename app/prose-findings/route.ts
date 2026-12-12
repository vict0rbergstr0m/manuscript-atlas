import { z } from "zod";
import { readOptionalFile } from "../../lib/atomic-json";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { activeManuscript } from "../../lib/manuscript";
import { dismissedRecord, findingsFileSchema, findingsPath } from "../../lib/schema/findings";
import { requireSession } from "../../lib/require-session";

const statusSchema = selectionSchema.extend({
  id: z.string().regex(/^f-[a-f0-9]{20}$/),
  dismissed: z.boolean(),
});

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to change findings.", 403);
  const edit = statusSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("That finding could not be changed.");
  const { id, dismissed } = edit.data;
  if (!dismissed) return applyEdit(edit.data, { kind: "finding", id });

  const active = await activeManuscript();
  if ("error" in active || !active.sourcePath) return editError("Open a master JSON to make this edit.", 403);
  const contents = await readOptionalFile(findingsPath(active.sourcePath)).catch(() => null);
  let finding;
  try {
    finding = findingsFileSchema.parse(JSON.parse(contents ?? "")).findings.find((entry) => entry.id === id);
  } catch {
    return editError("The findings file could not be read.", 409);
  }
  if (!finding) return editError("That finding is no longer there. Refresh the page.", 409);
  return applyEdit(edit.data, { kind: "finding", id, record: dismissedRecord(finding) });
}
