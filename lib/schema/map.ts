import { z } from "zod";
import { placeTypes } from "./place-types";
import { recordId } from "./plotlines";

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

export const mapSchema = z.object({
  /** An uploaded map image. The generated map replaced it; old files still load and the name is ignored. */
  image: z.string().refine((name) => Boolean(mapImageContentType(name))).optional(),
  /** Seeds the terrain noise of the generated map. */
  seed: z.number().int().optional(),
  /** How wide the map is in kilometres. */
  widthKm: z.number().positive().optional(),
  locations: z.array(z.object({
    id: recordId,
    name: z.string().trim().min(1),
    /** A location without both coordinates has no pin on the map. */
    x: coordinate.optional(),
    y: coordinate.optional(),
    aliases: z.array(z.string().trim().min(1)).optional(),
    /** Earlier names, so scene labels written with them still lead here. */
    formerNames: z.array(z.string().trim().min(1)).optional(),
    type: z.enum(placeTypes).optional(),
    /** The location this one lies inside, such as a tavern in a district in a city. */
    parentId: recordId.optional(),
    /** For terrain: how far it reaches, as a percentage of the map's width. */
    reach: z.number().min(0).max(100).optional(),
  })),
});

export const characterLocationsSchema = z.record(recordId, z.discriminatedUnion("status", [
  z.object({ status: z.literal("at"), locationId: recordId }),
  z.object({ status: z.literal("unknown") }),
  z.object({ status: z.literal("hidden") }),
]));
