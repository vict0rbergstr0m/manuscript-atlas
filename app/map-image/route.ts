import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { activeManuscript } from "../../lib/manuscript";
import { imageExtension, MapEditError, saveMapEdit, type MapChange } from "../../lib/map-edits";
import { mapImageContentType } from "../../lib/map-schema";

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
const selectionSchema = z.object({
  manuscript: z.string().min(1),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
});
const locationSchema = selectionSchema.extend({
  locationId: z.string().min(1),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});

function editError(error: string, status = 400) {
  return Response.json({ error }, { status });
}

function isSameOrigin(request: Request) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  return Boolean(host && origin === `${new URL(request.url).protocol}//${host}`);
}

async function applyMapEdit(selection: z.infer<typeof selectionSchema>, change: MapChange) {
  const active = await activeManuscript();
  if ("error" in active || active.filename !== selection.manuscript) {
    return editError("The active manuscript changed. Reopen the map and try again.", 409);
  }
  if (!active.sourcePath) return editError("Open a master JSON to edit its map.", 403);
  if (active.revision !== selection.revision) {
    return editError("The master JSON changed. Refresh the atlas and try again.", 409);
  }

  try {
    await saveMapEdit(active.sourcePath, selection.revision, change);
    return Response.json({ saved: true });
  } catch (error) {
    if (error instanceof MapEditError) return editError(error.message, 409);
    console.error("Could not save map edit", error);
    return editError("The map edit could not be saved. Check that the master JSON and its folder are writable.", 500);
  }
}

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
  return applyMapEdit(selection.data, { kind: "image", bytes, extension });
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return editError("Open the atlas on this computer to edit the map.", 403);
  const edit = locationSchema.safeParse(await request.json().catch(() => null));
  if (!edit.success) return editError("Select a location and enter X and Y coordinates from 0 to 100.");
  const { locationId, x, y } = edit.data;
  return applyMapEdit(edit.data, { kind: "location", id: locationId, x, y });
}
