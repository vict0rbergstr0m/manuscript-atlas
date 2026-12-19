import { z } from "zod";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import type { ManuscriptChange } from "../../lib/manuscript-edits";
import { MAX_BLOBS } from "../../lib/map-features";
import { tints } from "../../lib/schema/tints";
import { featureTypes } from "../../lib/schema/place-types";
import { quarterKinds, settlementSettingsSchema, wallShapeSchema } from "../../lib/schema/settlement";
import { blobSchema, mapFeatureSchema } from "../../lib/schema/map";
import { requireSession } from "../../lib/require-session";

const coordinate = z.number().min(0).max(100);
const id = z.string().min(1);
const blobEdit = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), x: coordinate, y: coordinate, reach: z.number().min(0.000001).max(24) }),
  z.object({ action: z.literal("move"), index: z.number().int().min(0), x: coordinate, y: coordinate }),
  z.object({ action: z.literal("reach"), index: z.number().int().min(0), reach: z.number().min(0.000001).max(24) }),
  z.object({ action: z.literal("remove"), index: z.number().int().min(0) }),
]);
const roadClass = z.enum(["king", "road", "track", "path"]);
const blobList = z.array(blobSchema).max(MAX_BLOBS);
const featureEdit = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), type: z.enum(featureTypes), x: coordinate, y: coordinate }),
  z.object({ action: z.literal("move"), id, x: coordinate, y: coordinate }),
  z.object({ action: z.literal("reach"), id, reach: coordinate.nullable() }),
  z.object({ action: z.literal("settlement"), id, settings: settlementSettingsSchema }),
  z.object({ action: z.literal("auto-roads"), id, autoRoads: z.boolean() }),
  z.object({ action: z.literal("remove"), id }),
  z.object({ action: z.literal("blob"), id, blob: blobEdit }),
  z.object({ action: z.literal("blobs"), id, blobs: blobList }),
  z.object({ action: z.literal("road"), fromId: id, toId: id, roadClass: roadClass.optional() }),
  z.object({ action: z.literal("roadclass"), id, roadClass: roadClass.nullable() }),
  z.object({ action: z.literal("unroad"), id }),
  z.object({ action: z.literal("promote"), id, name: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("restore"), feature: mapFeatureSchema }),
]);
const size = z.number().positive().max(100000);
/** One edit, as a request makes it or as a batch holds it. */
const item = z.union([
  z.object({ feature: featureEdit }),
  z.object({ placeId: id, x: coordinate, y: coordinate, parentId: id.optional() }),
  z.object({ placeId: id, reach: coordinate.nullable() }),
  z.object({ placeId: id, settlement: settlementSettingsSchema }),
  z.object({ placeId: id, autoRoads: z.boolean() }),
  z.object({ placeId: id, walled: z.boolean() }),
  z.object({ placeId: id, wallShape: wallShapeSchema.nullable() }),
  z.object({ placeId: id, tint: z.enum(tints).nullable() }),
  z.object({ placeId: id, character: z.object({ quarter: z.enum(quarterKinds).nullable().optional(), ruined: z.boolean().nullable().optional() }) }),
  z.object({ placeId: id, onWall: z.boolean() }),
  z.object({ placeId: id, blob: blobEdit }),
  z.object({ placeId: id, blobs: blobList }),
  z.object({ placeId: id, unplace: z.literal(true), hidden: z.boolean().optional() }),
  z.object({ placeId: id, parent: id.nullable() }),
  z.object({
    settings: z.object({ seed: z.number().int().nullable().optional(), widthKm: size.nullable().optional(), heightKm: size.nullable().optional() })
      .refine(({ seed, widthKm, heightKm }) => seed !== undefined || widthKm !== undefined || heightKm !== undefined),
  }),
]);
type Item = z.infer<typeof item>;
const edits = z.union([
  z.object({ locationId: id, x: coordinate, y: coordinate, parentId: id.optional() }),
  z.object({ batch: z.array(item).min(1).max(500) }),
  item,
]);

function toChange(data: Item | { locationId: string; x: number; y: number; parentId?: string }): ManuscriptChange {
  if ("feature" in data) return { kind: "feature", edit: data.feature };
  if ("settings" in data) return { kind: "map-settings", ...data.settings };
  if ("locationId" in data) return { kind: "location", id: data.locationId, x: data.x, y: data.y, parentId: data.parentId };
  if ("settlement" in data) return { kind: "settlement", id: data.placeId, settings: data.settlement };
  if ("autoRoads" in data) return { kind: "auto-roads", id: data.placeId, autoRoads: data.autoRoads };
  if ("walled" in data) return { kind: "district-wall", id: data.placeId, walled: data.walled };
  if ("wallShape" in data) return { kind: "wall-shape", id: data.placeId, shape: data.wallShape };
  if ("tint" in data) return { kind: "district-tint", id: data.placeId, tint: data.tint };
  if ("character" in data) return { kind: "district-type", id: data.placeId, ...data.character };
  if ("onWall" in data) return { kind: "on-wall", id: data.placeId, onWall: data.onWall };
  if ("blobs" in data) return { kind: "blobs", id: data.placeId, blobs: data.blobs };
  if ("blob" in data) return { kind: "blob", id: data.placeId, edit: data.blob };
  if ("reach" in data) return { kind: "reach", id: data.placeId, reach: data.reach };
  if ("unplace" in data) return { kind: "unplace", id: data.placeId, ...(data.hidden === undefined ? {} : { hidden: data.hidden }) };
  if ("parent" in data) return { kind: "parent", id: data.placeId, parentId: data.parent };
  return { kind: "place", id: data.placeId, x: data.x, y: data.y, parentId: data.parentId };
}

export async function PATCH(request: Request) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit the map.", 403);
  const body = await request.json().catch(() => null);
  const selection = selectionSchema.safeParse(body), edit = edits.safeParse(body);
  if (!selection.success || !edit.success) return editError("Choose valid map coordinates, terrain reach, population (50–1,000,000), density (250–50,000 people/km²), or map settings.");
  const data = edit.data;
  return applyEdit(selection.data, "batch" in data ? { kind: "batch", changes: data.batch.map(toChange) } : toChange(data));
}
