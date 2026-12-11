import "server-only";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { mapImageContentType } from "./schema/map";

/** An image stored beside the project. `name` must be a plain PNG, JPEG, or WebP file name. */
export async function serveImage(sourcePath: string, name: string) {
  const contentType = mapImageContentType(name);
  if (!contentType) return new Response(null, { status: 404 });
  try {
    const file = await open(path.join(path.dirname(sourcePath), name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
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
