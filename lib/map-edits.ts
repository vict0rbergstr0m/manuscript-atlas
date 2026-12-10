import "server-only";
import { randomUUID } from "node:crypto";
import { chmod, open, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Manuscript } from "./manuscript";
import { fileRevision, readRegularFile } from "./vault";

export type MapChange =
  | { kind: "image"; bytes: Buffer; extension: string }
  | { kind: "location"; id: string; x: number; y: number };

export class MapEditError extends Error {}

let writeQueue: Promise<void> = Promise.resolve();

export function imageExtension(bytes: Buffer) {
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      bytes.toString("ascii", 12, 16) === "IHDR") return "png";
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
}

export function saveMapEdit(sourcePath: string, revision: string, change: MapChange): Promise<void> {
  const write = writeQueue.then(async () => {
    const source = await readRegularFile(sourcePath);
    const conflict = "The master JSON changed. Refresh the atlas and try again.";
    if (fileRevision(source) !== revision) throw new MapEditError(conflict);

    // Keep the original JSON object so fields outside the map survive the write.
    const master: { map?: Manuscript["map"] } = JSON.parse(source);
    const map = master.map ?? { locations: [] };
    const directory = path.dirname(sourcePath);
    const temporary = path.join(directory, `.${randomUUID()}.tmp`);
    let uploadedPath: string | undefined;
    let saved = false;
    try {
      if (change.kind === "location") {
        const location = map.locations.find(({ id }) => id === change.id);
        if (!location) throw new MapEditError("This location is no longer in the master JSON.");
        location.x = change.x;
        location.y = change.y;
      } else {
        const stem = path.basename(sourcePath, path.extname(sourcePath))
          .replace(/[^a-z0-9_-]+/gi, "-").slice(0, 50).replace(/^-+|-+$/g, "") || "manuscript";
        const image = `${stem}-map-${randomUUID()}.${change.extension}`;
        const destination = path.join(directory, image);
        const file = await open(destination, "wx");
        uploadedPath = destination;
        try {
          await file.writeFile(change.bytes);
        } finally {
          await file.close();
        }
        map.image = image;
      }

      master.map = map;
      const mode = (await stat(sourcePath)).mode & 0o777;
      await writeFile(temporary, `${JSON.stringify(master, null, 2)}\n`, { flag: "wx" });
      await chmod(temporary, mode);
      if (await readRegularFile(sourcePath) !== source) throw new MapEditError(conflict);
      await rename(temporary, sourcePath);
      saved = true;
    } finally {
      await rm(temporary, { force: true });
      if (!saved && uploadedPath) await rm(uploadedPath, { force: true });
    }
  });

  writeQueue = write.catch(() => undefined);
  return write;
}
