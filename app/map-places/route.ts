import { z } from "zod";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import type { ManuscriptChange } from "../../lib/manuscript-edits";
import { featureTypes } from "../../lib/schema/place-types";

const coordinate = z.number().min(0).max(100);
const pointSchema = selectionSchema.extend({ x: coordinate, y: coordinate, parentId: z.string().min(1).optional() });
const id = z.string().min(1);
const blobEdit = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), x: coordinate, y: coordinate, reach: z.number().min(0.5).max(24) }),
  z.object({ action: z.literal("move"), index: z.number().int().min(0), x: coordinate, y: coordinate }),
  z.object({ action: z.literal("reach"), index: z.number().int().min(0), reach: z.number().min(0.5).max(24) }),
  z.object({ action: z.literal("remove"), index: z.number().int().min(0) }),
]);
const featureEdit = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), type: z.enum(featureTypes), x: coordinate, y: coordinate }),
  z.object({ action: z.literal("move"), id, x: coordinate, y: coordinate }),
  z.object({ action: z.literal("reach"), id, reach: coordinate.nullable() }),
  z.object({ action: z.literal("remove"), id }),
  z.object({ action: z.literal("blob"), id, blob: blobEdit }),
  z.object({ action: z.literal("road"), fromId: id, toId: id }),
  z.object({ action: z.literal("unroad"), id }),
  z.object({ action: z.literal("promote"), id, name: z.string().trim().min(1).max(200) }),
]);
const size = z.number().positive().max(100000);
const batchItem = z.union([
  pointSchema.extend({ placeId: z.string().min(1) }),
  selectionSchema.extend({ placeId: z.string().min(1), unplace: z.literal(true) }),
  selectionSchema.extend({ feature: featureEdit }),
]);
const edits = z.union([
  selectionSchema.extend({ feature: featureEdit }),
  pointSchema.extend({ placeId: z.string().min(1) }),
  pointSchema.extend({ locationId: z.string().min(1) }),
  selectionSchema.extend({ placeId: z.string().min(1), reach: coordinate.nullable() }),
  selectionSchema.extend({ placeId: z.string().min(1), blob: blobEdit }),
  selectionSchema.extend({ placeId: z.string().min(1), unplace: z.literal(true) }),
  selectionSchema.extend({
    settings: z.object({ seed: z.number().int().optional(), widthKm: size.optional(), heightKm: size.optional() })
      .refine(({ seed, widthKm, heightKm }) => seed !== undefined || widthKm !== undefined || heightKm !== undefined),
  }),
  selectionSchema.extend({ batch: z.array(batchItem).min(1).max(500) }),
]);

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit the map.", 403);
  const edit = edits.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Choose a place and a position, a reach from 0 to 100, an unnamed feature, or map settings.");
  const data = edit.data;
  let change: ManuscriptChange;
  if ("batch" in data) {
    change = { kind: "batch", changes: data.batch.map((item): ManuscriptChange => {
      if ("feature" in item) return { kind: "feature", edit: item.feature };
      if ("unplace" in item) return { kind: "unplace", id: item.placeId };
      return { kind: "place", id: item.placeId, x: item.x, y: item.y, parentId: item.parentId };
    }) };
  } else if ("feature" in data) change = { kind: "feature", edit: data.feature };
  else if ("settings" in data) change = { kind: "map-settings", ...data.settings };
  else if ("blob" in data) change = { kind: "blob", id: data.placeId, edit: data.blob };
  else if ("reach" in data) change = { kind: "reach", id: data.placeId, reach: data.reach };
  else if ("unplace" in data) change = { kind: "unplace", id: data.placeId };
  else {
    const { x, y, parentId } = data;
    change = "placeId" in data ? { kind: "place", id: data.placeId, x, y, parentId } : { kind: "location", id: data.locationId, x, y, parentId };
  }
  return applyEdit(data, change);
}
