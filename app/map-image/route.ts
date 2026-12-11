import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { activeManuscript } from "../../lib/manuscript";
import { applyEdit, editError, isSameOrigin, selectionSchema } from "../../lib/edit-request";
import { imageExtension } from "../../lib/manuscript-edits";
import { mapImageContentType } from "../../lib/schema/map";

export async function GET(request: Request) {
  const manuscript = await activeManuscript();
  const parameters = new URL(request.url).searchParams;
  const selected = parameters.get("manuscript");
  if ("error" in manuscript || selected !== manuscript.filename || !manuscript.sourcePath || !manuscript.data.map?.image) {
    return new Response(null, { status: 404 });
  }

  const image = manuscript.data.map.image;
  const requestedImage = parameters.get("image");
  if (requestedImage && requestedImage !== image) return new Response(null, { status: 404 });
  const contentType = mapImageContentType(image);
  if (!contentType) return new Response(null, { status: 404 });

  const filename = path.join(path.dirname(manuscript.sourcePath), image);
  try {
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) return new Response(null, { status: 404 });
      return new Response(await file.readFile(), {
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } finally {
      await file.close();
    }
  } catch {
    return new Response(null, { status: 404 });
  }
}


const maxImageSize = 20 * 1024 * 1024;
const pointSchema = selectionSchema.extend({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});
const locationSchema = z.union([
  pointSchema.extend({ placeId: z.string().min(1) }),
  pointSchema.extend({ locationId: z.string().min(1) }),
]);

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit the map.", 403);
  if (Number(request.headers.get("content-length")) > maxImageSize + 64 * 1024) {
    return editError("Choose an image smaller than 20 MB.", 413);
  }

  const form = await request.formData().catch(() => null);
  const selection = selectionSchema.safeParse({ manuscript: form?.get("manuscript"), revision: form?.get("revision") });
  const image = form?.get("image");
  if (!selection.success || !(image instanceof File) || !image.size) {
    return editError("Choose a PNG, JPEG, or WebP map image.");
  }
  if (image.size > maxImageSize) return editError("Choose an image smaller than 20 MB.", 413);

  const bytes = Buffer.from(await image.arrayBuffer());
  const extension = imageExtension(bytes);
  if (!extension) return editError("Choose a PNG, JPEG, or WebP map image.");
  return applyEdit(selection.data, { kind: "image", bytes, extension });
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit the map.", 403);
  const edit = locationSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Select a location and enter X and Y coordinates from 0 to 100.");
  const { x, y } = edit.data;
  const change = "placeId" in edit.data
    ? { kind: "place" as const, id: edit.data.placeId, x, y }
    : { kind: "location" as const, id: edit.data.locationId, x, y };
  return applyEdit(edit.data, change);
}
