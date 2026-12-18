import { z } from "zod";
import { conditionSchema } from "./conditions";
import { featureTypes, placeTypes } from "./place-types";
import { tints } from "./tints";
import { recordId } from "./plotlines";
import { densitySchema, planFields, populationSchema } from "./settlement";

export function mapImageContentType(name: string) {
  if (!name || name.startsWith(".") || /[\\/\p{Cc}]/u.test(name)) return undefined;
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "png" && name.includes(".")) return "image/png";
  if ((extension === "jpg" || extension === "jpeg") && name.includes(".")) return "image/jpeg";
  if (extension === "webp" && name.includes(".")) return "image/webp";
}

const coordinate = z.number().min(0).max(100);

export const placeDescriptionSchema = z.object({
  description: z.string().trim(),
  visibleFromChapterId: recordId.optional(),
});

/** An extra blob of a place: a spot and how far it reaches, in percent of the map's width. The place's own position and reach are the first blob. */
export const blobSchema = z.object({ x: coordinate, y: coordinate, reach: z.number().min(0.000001).max(24) });
export type MapBlob = z.infer<typeof blobSchema>;

/** A village, lake, forest or the like that belongs to the map and not to the story. */
const placeSettingsFields = { population: populationSchema.nullable().optional(), density: densitySchema.nullable().optional(), ...planFields, autoRoads: z.boolean().optional() };
const featureSchema = z.object({ id: recordId, type: z.enum(featureTypes), x: coordinate, y: coordinate, reach: z.number().min(0).max(100).optional(), blobs: z.array(blobSchema).optional(), ...placeSettingsFields });
/** A road between two locations or features, by ID. */
/** `roadClass` is how the road is drawn; the traffic between its places decides when it is missing. */
const roadSchema = z.object({ id: recordId, type: z.literal("road"), fromId: recordId, toId: recordId, roadClass: z.enum(["king", "road", "track", "path"]).optional() });
export const mapFeatureSchema = z.union([featureSchema, roadSchema]);
export type MapFeature = z.infer<typeof mapFeatureSchema>;

export const mapSchema = z.object({
  /** An uploaded map image. The generated map replaced it; old files still load and the name is ignored. */
  image: z.string().refine((name) => Boolean(mapImageContentType(name))).optional(),
  /** Seeds the terrain noise of the generated map. */
  seed: z.number().int().optional(),
  /** How wide the map is in kilometres. */
  widthKm: z.number().positive().optional(),
  /** How tall it is; 70% of the width when missing. */
  heightKm: z.number().positive().optional(),
  /** Unnamed places and the roads drawn between places. They never show up as locations. */
  features: z.array(mapFeatureSchema).optional(),
  locations: z.array(z.object({
    id: recordId,
    name: z.string().trim().min(1),
    /** A location without both coordinates has no pin on the map. */
    x: coordinate.optional(),
    y: coordinate.optional(),
    /** An explicitly removed place must not be suggested on the map until placed again. */
    hidden: z.boolean().optional(),
    aliases: z.array(z.string().trim().min(1)).optional(),
    /** Earlier names, so scene labels written with them still lead here. */
    formerNames: z.array(z.string().trim().min(1)).optional(),
    type: z.enum(placeTypes).optional(),
    ...placeSettingsFields,
    /** A district with its own wall inside the city wall. */
    walled: z.boolean().optional(),
    /** The colour an author gave a district in the city view; nothing stored is a colour chosen automatically. */
    tint: z.enum(tints).optional(),
    /** A place whose spot the wall of its district or city runs through. */
    onWall: z.boolean().optional(),
    /** The location this one lies inside, such as a tavern in a district in a city. */
    parentId: recordId.optional(),
    /** For terrain: how far it reaches, as a percentage of the map's width. */
    reach: z.number().min(0).max(100).optional(),
    /** More ground for a terrain place, realm, region or settlement, next to its own position. */
    blobs: z.array(blobSchema).optional(),
    /** What the text says about where it lies, relative to other places. */
    conditions: z.array(conditionSchema).optional(),
  })),
});

export const characterLocationsSchema = z.record(recordId, z.discriminatedUnion("status", [
  z.object({ status: z.literal("at"), locationId: recordId }),
  z.object({ status: z.literal("unknown") }),
  z.object({ status: z.literal("hidden") }),
]));
