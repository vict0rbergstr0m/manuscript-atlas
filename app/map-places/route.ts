import { z } from "zod";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import type { ManuscriptChange } from "../../lib/manuscript-edits";

const coordinate = z.number().min(0).max(100);
const pointSchema = selectionSchema.extend({ x: coordinate, y: coordinate, parentId: z.string().min(1).optional() });
const edits = z.union([
  pointSchema.extend({ placeId: z.string().min(1) }),
  pointSchema.extend({ locationId: z.string().min(1) }),
  selectionSchema.extend({ placeId: z.string().min(1), reach: coordinate.nullable() }),
  selectionSchema.extend({ placeId: z.string().min(1), unplace: z.literal(true) }),
  selectionSchema.extend({
    settings: z.object({ seed: z.number().int().optional(), widthKm: z.number().positive().max(100000).optional() })
      .refine(({ seed, widthKm }) => seed !== undefined || widthKm !== undefined),
  }),
]);

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit the map.", 403);
  const edit = edits.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Choose a place and a position, a reach from 0 to 100, or map settings.");
  const data = edit.data;
  let change: ManuscriptChange;
  if ("settings" in data) change = { kind: "map-settings", ...data.settings };
  else if ("reach" in data) change = { kind: "reach", id: data.placeId, reach: data.reach };
  else if ("unplace" in data) change = { kind: "unplace", id: data.placeId };
  else {
    const { x, y, parentId } = data;
    change = "placeId" in data ? { kind: "place", id: data.placeId, x, y, parentId } : { kind: "location", id: data.locationId, x, y, parentId };
  }
  return applyEdit(data, change);
}
