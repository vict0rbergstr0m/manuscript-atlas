import "server-only";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { queueWrite, writeJsonFile, WriteConflict } from "./atomic-json";
import { applyAuthorEdit, ManuscriptEditError } from "./author-edits";
import type { Manuscript } from "./manuscript";
import { editBlobs, editFeatures, replaceBlobs, setAutomaticRoads, setDistrictTint, setDistrictType, setDistrictWall, setOnWall, setSettlementSettings, setWallShape, type BlobEdit, type FeatureEdit } from "./map-features";
import type { MapBlob } from "./schema/map";
import type { Tint } from "./schema/tints";
import type { QuarterKind } from "./schema/settlement";
import type { SettlementSettings } from "./schema/settlement";
import { canRouteRoad, mapInput } from "./map-gen";
import { buildMapPlaces } from "./map-list";
import { buildPlaces } from "./places";
import { isLayered, parseLayers, projectRevision, readProjectFiles, type ProjectFiles } from "./project-files";
import { authorSchema, emptyAuthor } from "./schema/layers";
import type { EditAction } from "./schema/edit-actions";
import type { Dismissed } from "./schema/findings";
import { merge, splitTitles } from "./schema/merge";
import { mappedPlaceId } from "./schema/place-names";
import { titleTerms } from "./schema/titles";
import { files as storage } from "./storage";

export { ManuscriptEditError };

function validateRoad(data: Manuscript, edit: Extract<FeatureEdit, { action: "road" }>) {
  const features = data.map?.features ?? [];
  const featureIds = new Set(features.filter((feature) => feature.type !== "road").map((feature) => feature.id));
  const endpoint = (id: string) => featureIds.has(id) ? id : mappedPlaceId(id);
  const input = mapInput(buildMapPlaces(data, buildPlaces(data)), features, data.map?.seed ?? 1, data.map?.widthKm ?? 400, data.map?.heightKm);
  if (!canRouteRoad(input, endpoint(edit.fromId), endpoint(edit.toId))) {
    throw new ManuscriptEditError("No land route between those places. Choose two places connected by land.");
  }
}

export type ManuscriptChange =
  | { kind: "batch"; changes: ManuscriptChange[] }
  | { kind: "portrait"; id: string; bytes: Buffer; extension: string }
  /** A null colour or portrait goes back to having none of your own. */
  | { kind: "look"; id: string; color?: string | null; portrait?: null }
  /** A position on the map. `parentId` (a place page ID) also puts the place inside another, in the same save. */
  | { kind: "location"; id: string; x: number; y: number; parentId?: string }
  | { kind: "place"; id: string; x: number; y: number; parentId?: string }
  /** Takes a place off the map, marked as removed unless `hidden` is false, which puts it back to never having been placed. */
  | { kind: "unplace"; id: string; hidden?: boolean }
  /** Puts a place inside another, or inside none (null), without moving it. */
  | { kind: "parent"; id: string; parentId: string | null }
  /** How far a terrain place reaches, in percent of the map's width; null goes back to the default. */
  | { kind: "reach"; id: string; reach: number | null }
  | { kind: "settlement"; id: string; settings: SettlementSettings }
  | { kind: "auto-roads"; id: string; autoRoads: boolean }
  | { kind: "district-wall"; id: string; walled: boolean }
  /** How smooth a district's wall is, 0 to 100; null goes back to rugged. */
  | { kind: "wall-shape"; id: string; shape: number | null }
  /** The colour of a district in the city view; null goes back to automatic. */
  | { kind: "district-tint"; id: string; tint: Tint | null }
  | { kind: "district-type"; id: string; quarter?: QuarterKind | null; ruined?: boolean | null }
  /** The wall of the place's district or city runs through its spot. */
  | { kind: "on-wall"; id: string; onWall: boolean }
  /** Extra blobs of a terrain place, realm, region or settlement. */
  | { kind: "blob"; id: string; edit: BlobEdit }
  /** All the extra blobs of a place at once, which replace the ones it has. */
  | { kind: "blobs"; id: string; blobs: MapBlob[] }
  /** A null goes back to the default. */
  | { kind: "map-settings"; seed?: number | null; widthKm?: number | null; heightKm?: number | null }
  /** Unnamed places and roads on the map. Returns the ID of what was added. */
  | { kind: "feature"; edit: FeatureEdit }
  | { kind: "place-description"; id: string; description: string; visibleFromChapterId?: string }
  | { kind: "plot"; id: string; category: string; characterIds: string[] }
  /** The author's watch words and ignored words for the prose statistics. */
  | { kind: "words"; list: "watch" | "ignored"; word: string; remove: boolean }
  | { kind: "record"; action: EditAction }
  /** Dismisses an AI finding, or brings it back when `record` is missing. */
  | { kind: "finding"; id: string; record?: Dismissed };

export function imageExtension(bytes: Buffer) {
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      bytes.toString("ascii", 12, 16) === "IHDR") return "png";
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
}

function placeLocation(master: Manuscript, change: Extract<ManuscriptChange, { kind: "location" | "place" }>) {
  if (change.parentId) throw new ManuscriptEditError("Upgrade the project to edit it.");
  const map = master.map ?? { locations: [] };
  const entry = change.kind === "place" ? buildPlaces(master).places.get(change.id) : undefined;
  const locationId = change.kind === "location" ? change.id : entry?.mapLocationId;
  const location = map.locations.find(({ id }) => id === locationId);
  if (location) {
    location.x = change.x;
    location.y = change.y;
    delete location.hidden;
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

/** The map location of a place that is already one. */
function mappedLocation(master: Manuscript, placeId: string) {
  const id = buildPlaces(master).places.get(placeId)?.mapLocationId;
  const location = master.map?.locations.find((entry) => entry.id === id);
  if (!location) throw new ManuscriptEditError("This place is not on the map yet.");
  return location;
}

function mapSettings(master: Manuscript, { seed, widthKm, heightKm }: Extract<ManuscriptChange, { kind: "map-settings" }>) {
  master.map = { ...(master.map ?? { locations: [] }) };
  for (const [key, value] of Object.entries({ seed, widthKm, heightKm }) as ["seed" | "widthKm" | "heightKm", number | null | undefined][]) {
    if (value === null) delete master.map[key];
    else if (value !== undefined) master.map[key] = value;
  }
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

const conflict = "The project files changed. Refresh the atlas and try again.";

async function writeImage(masterPath: string, change: Extract<ManuscriptChange, { kind: "portrait" }>) {
  const stem = path.basename(masterPath, path.extname(masterPath))
    .replace(/[^a-z0-9_-]+/gi, "-").slice(0, 50).replace(/^-+|-+$/g, "") || "manuscript";
  const name = `${stem}-portrait-${randomUUID()}.${change.extension}`;
  const destination = path.join(path.dirname(masterPath), name);
  await storage().writeBytes(destination, change.bytes, { expected: "absent" });
  return { name, destination };
}

/** Version 1 projects keep everything in the master. */
async function saveToMaster(sourcePath: string, files: ProjectFiles, change: ManuscriptChange) {
  if (change.kind === "words") throw new ManuscriptEditError("Upgrade the project to save word lists.");
  if (change.kind === "record") throw new ManuscriptEditError("Upgrade the project to edit it.");
  if (change.kind === "finding") throw new ManuscriptEditError("Upgrade the project to use AI findings.");
  if (change.kind === "look" || change.kind === "portrait") throw new ManuscriptEditError("Upgrade the project to choose colours and portraits.");
  // Keep the original JSON object so fields outside the edit survive the write.
  const master: Manuscript = JSON.parse(files.master);
  let uploadedPath: string | undefined;
  let saved = false;
  let result: string | undefined;
  try {
    const changes: ManuscriptChange[] = change.kind === "batch" ? change.changes : [change];
    for (const item of changes) {
      if (item.kind === "batch") throw new ManuscriptEditError("Nested map edits are not supported.");
      if (item.kind === "plot") {
        organizePlot(master, item);
      } else if (item.kind === "place-description") {
        updatePlaceDescription(master, item);
      } else if (item.kind === "unplace") {
        const location = mappedLocation(master, item.id);
        delete location.x;
        delete location.y;
        if (item.hidden === false) delete location.hidden;
        else location.hidden = true;
      } else if (item.kind === "parent") {
        throw new ManuscriptEditError("Upgrade the project to edit it.");
      } else if (item.kind === "reach") {
        const location = mappedLocation(master, item.id);
        if (item.reach === null) delete location.reach;
        else location.reach = item.reach;
      } else if (item.kind === "settlement") {
        const location = mappedLocation(master, item.id);
        setSettlementSettings(location, item.settings);
        // Nothing stored is the default, so a null leaves nothing behind.
        if (location.population === null) delete location.population;
        if (location.density === null) delete location.density;
      } else if (item.kind === "auto-roads") {
        setAutomaticRoads(mappedLocation(master, item.id), item.autoRoads);
      } else if (item.kind === "district-wall") {
        setDistrictWall(mappedLocation(master, item.id), item.walled);
      } else if (item.kind === "wall-shape") {
        setWallShape(mappedLocation(master, item.id), item.shape);
      } else if (item.kind === "district-tint") {
        setDistrictTint(mappedLocation(master, item.id), item.tint);
      } else if (item.kind === "district-type") {
        setDistrictType(mappedLocation(master, item.id), item);
      } else if (item.kind === "on-wall") {
        setOnWall(mappedLocation(master, item.id), item.onWall);
      } else if (item.kind === "blob") {
        const location = mappedLocation(master, item.id), blobs = editBlobs(location.blobs, item.edit);
        if (blobs.length) location.blobs = blobs;
        else delete location.blobs;
      } else if (item.kind === "blobs") {
        const location = mappedLocation(master, item.id), blobs = replaceBlobs(item.blobs);
        if (blobs.length) location.blobs = blobs;
        else delete location.blobs;
      } else if (item.kind === "map-settings") {
        mapSettings(master, item);
      } else if (item.kind === "feature") {
        if (item.edit.action === "promote") throw new ManuscriptEditError("Upgrade the project to add locations.");
        master.map ??= { locations: [] };
        const list = master.map.features ??= [];
        result = editFeatures({ own: list, known: list, places: master.map.locations.map(({ id }) => id) }, item.edit);
        if (item.edit.action === "road") validateRoad(master, item.edit);
      } else if (item.kind !== "words" && item.kind !== "record" && item.kind !== "finding" && item.kind !== "look" && item.kind !== "portrait") {
        placeLocation(master, item);
      }
    }
    await writeJsonFile(sourcePath, master, { expected: files.master });
    saved = true;
  } finally {
    if (!saved && uploadedPath) await storage().remove(uploadedPath);
  }
  return result;
}

/** Layered projects never rewrite the master. Edits go to the author file, new categories to setup. */
async function saveToLayers(sourcePath: string, files: ProjectFiles, change: ManuscriptChange) {
  const parsed = parseLayers(files, JSON.parse(files.master));
  const setup = JSON.parse(files.setup!);
  const author = files.author === null ? emptyAuthor() : JSON.parse(files.author);
  const setupBefore = JSON.stringify(setup);
  // Edits are compared with the AI's records as the app shows them.
  const analysis = splitTitles(parsed.analysis, titleTerms(parsed.analysis.glossary, parsed.author.added.glossary));
  const layers = { view: merge(parsed.setup, parsed.analysis, parsed.author).data, analysis, setup, author };
  const mode = (await storage().stat(sourcePath))?.mode;
  let uploadedPath: string | undefined;
  let saved = false;
  let result: string | undefined;
  try {
    const changes: ManuscriptChange[] = change.kind === "batch" ? change.changes : [change];
    for (const item of changes) {
      if (item.kind === "batch") throw new ManuscriptEditError("Nested map edits are not supported.");
      if (item.kind === "portrait") {
        const image = await writeImage(sourcePath, item);
        uploadedPath = image.destination;
        applyAuthorEdit(layers, { kind: "look", id: item.id, portrait: image.name });
      } else {
        const next = applyAuthorEdit(layers, item);
        if (typeof next === "string") result = next;
        if (item.kind === "feature" && item.edit.action === "road") {
          // The author file as written may leave out empty sections, which merge expects filled in.
          validateRoad(merge(parsed.setup, parsed.analysis, authorSchema.parse(structuredClone(author))).data, item.edit);
        }
      }
    }
    const latest = await readProjectFiles(sourcePath);
    if (projectRevision(latest, true) !== projectRevision(files, true)) throw new ManuscriptEditError(conflict);
    if (JSON.stringify(setup) !== setupBefore) {
      await writeJsonFile(files.paths.setup, setup, { expected: files.setup });
    }
    await writeJsonFile(files.paths.author, author, { expected: files.author, mode });
    saved = true;
  } finally {
    if (!saved && uploadedPath) await storage().remove(uploadedPath);
  }
  return result;
}

/** Returns the ID of a record that was added or merged into. */
export function saveManuscriptEdit(sourcePath: string, revision: string, change: ManuscriptChange): Promise<string | undefined> {
  return queueWrite(async () => {
    const files = await readProjectFiles(sourcePath);
    const layered = isLayered(files, JSON.parse(files.master));
    if (projectRevision(files, layered) !== revision) throw new ManuscriptEditError(conflict);
    try {
      return await (layered ? saveToLayers : saveToMaster)(sourcePath, files, change) ?? undefined;
    } catch (error) {
      if (error instanceof WriteConflict) throw new ManuscriptEditError(conflict);
      throw error;
    }
  });
}
