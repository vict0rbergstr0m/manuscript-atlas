import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { activeManuscript } from "../../lib/manuscript";
import { mapImageContentType } from "../../lib/map-schema";

export async function GET(request: Request) {
  const manuscript = await activeManuscript();
  const selected = new URL(request.url).searchParams.get("manuscript");
  if ("error" in manuscript || selected !== manuscript.filename || !manuscript.sourcePath || !manuscript.data.map?.image) {
    return new Response(null, { status: 404 });
  }

  const image = manuscript.data.map.image;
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
