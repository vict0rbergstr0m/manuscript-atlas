import { z } from "zod";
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
  image: z.string().refine((name) => Boolean(mapImageContentType(name))).optional(),
  locations: z.array(z.object({
    id: recordId,
    name: z.string().trim().min(1),
    x: coordinate,
    y: coordinate,
  })),
});

export const characterLocationsSchema = z.record(recordId, z.discriminatedUnion("status", [
  z.object({ status: z.literal("at"), locationId: recordId }),
  z.object({ status: z.literal("unknown") }),
  z.object({ status: z.literal("hidden") }),
]));
