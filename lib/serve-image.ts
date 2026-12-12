import "server-only";
import path from "node:path";
import { mapImageContentType } from "./schema/map";
import { files } from "./storage";

/** An image stored beside the project. `name` must be a plain PNG, JPEG, or WebP file name. */
export async function serveImage(sourcePath: string, name: string) {
  const contentType = mapImageContentType(name);
  if (!contentType) return new Response(null, { status: 404 });
  try {
    const image = await files().readBytes(path.join(path.dirname(sourcePath), name));
    if (!image) return new Response(null, { status: 404 });
    return new Response(image.bytes as BodyInit, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
