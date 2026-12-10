import "server-only";
import { randomUUID } from "node:crypto";
import { chmod, open, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildPlaces } from "./places";
import type { Manuscript } from "./manuscript";
import { fileRevision, readRegularFile } from "./vault";

export type ManuscriptChange =
  | { kind: "image"; bytes: Buffer; extension: string }
  | { kind: "location"; id: string; x: number; y: number }
  | { kind: "place"; id: string; x: number; y: number }
  | { kind: "place-description"; id: string; description: string; visibleFromChapterId?: string }
  | { kind: "plot"; id: string; category: string; characterIds: string[] };

export class ManuscriptEditError extends Error {}

let writeQueue: Promise<void> = Promise.resolve();

export function imageExtension(bytes: Buffer) {
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      bytes.toString("ascii", 12, 16) === "IHDR") return "png";
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
}

function placeLocation(master: Manuscript, change: Extract<ManuscriptChange, { kind: "location" | "place" }>) {
  const map = master.map ?? { locations: [] };
  const entry = change.kind === "place" ? buildPlaces(master).places.get(change.id) : undefined;
  const locationId = change.kind === "location" ? change.id : entry?.mapLocationId;
  const location = map.locations.find(({ id }) => id === locationId);
  if (location) {
    location.x = change.x;
    location.y = change.y;
  } else if (entry && !locationId) {
    map.locations.push({ id: entry.id, name: entry.name, x: change.x, y: change.y });
  } else {
    throw new ManuscriptEditError("This place is no longer in the master JSON.");
  }

  if (entry) {
    for (const scene of entry.scenes) scene.locationId ??= locationId ?? entry.id;
  }
  master.map = map;
}

function organizePlot(master: Manuscript, change: Extract<ManuscriptChange, { kind: "plot" }>) {
  const plot = master.plotlines?.find(({ id }) => id === change.id);
  if (!plot) throw new ManuscriptEditError("This plotline is no longer in the master JSON.");
  const characterIds = new Set(master.characters.map(({ id }) => id));
  if (change.characterIds.some((id) => !characterIds.has(id))) {
    throw new ManuscriptEditError("One of the selected characters is no longer in the master JSON.");
  }
  const category = master.plotlines?.find((entry) => entry.category?.trim().toLowerCase() === change.category.toLowerCase())?.category;
  if (change.category) plot.category = category ?? change.category;
  else delete plot.category;
  if (change.characterIds.length) plot.characterIds = [...new Set(change.characterIds)];
  else delete plot.characterIds;
}

function updatePlaceDescription(master: Manuscript, change: Extract<ManuscriptChange, { kind: "place-description" }>) {
  const { id, description, visibleFromChapterId } = change;
  if (!buildPlaces(master).places.has(id)) throw new ManuscriptEditError("This place is no longer in the master JSON.");
  if (visibleFromChapterId && !master.chapters.some((chapter) => chapter.id === visibleFromChapterId)) {
    throw new ManuscriptEditError("The selected chapter is no longer in the master JSON.");
  }
  if (description) {
    master.placeDetails = { ...master.placeDetails, [id]: { description, visibleFromChapterId } };
  } else if (master.placeDetails) {
    delete master.placeDetails[id];
    if (Object.keys(master.placeDetails).length === 0) delete master.placeDetails;
  }
}

export function saveManuscriptEdit(sourcePath: string, revision: string, change: ManuscriptChange): Promise<void> {
  const write = writeQueue.then(async () => {
    const source = await readRegularFile(sourcePath);
    const conflict = "The master JSON changed. Refresh the atlas and try again.";
    if (fileRevision(source) !== revision) throw new ManuscriptEditError(conflict);

    // Keep the original JSON object so fields outside the edit survive the write.
    const master: Manuscript = JSON.parse(source);
    const directory = path.dirname(sourcePath);
    const temporary = path.join(directory, `.${randomUUID()}.tmp`);
    let uploadedPath: string | undefined;
    let saved = false;
    try {
      if (change.kind === "plot") {
        organizePlot(master, change);
      } else if (change.kind === "place-description") {
        updatePlaceDescription(master, change);
      } else if (change.kind === "image") {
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
        master.map = { ...(master.map ?? { locations: [] }), image };
      } else {
        placeLocation(master, change);
      }

      const mode = (await stat(sourcePath)).mode & 0o777;
      await writeFile(temporary, `${JSON.stringify(master, null, 2)}\n`, { flag: "wx" });
      await chmod(temporary, mode);
      if (await readRegularFile(sourcePath) !== source) throw new ManuscriptEditError(conflict);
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
