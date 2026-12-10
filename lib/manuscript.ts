import "server-only";
import { readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import demoManuscript from "../examples/lantern-archive.json";
import demoNotes from "../examples/lantern-archive.notes.json";
import { localManuscriptId, localManuscriptPrefix, rememberedManuscript, rememberManuscript } from "./local-manuscripts";
import { characterLocationsSchema, mapSchema, placeDescriptionSchema } from "./map-schema";
import type { NoteStore } from "./notes";
import { checkPlotlines, plotConnectionSchema, plotlineSchema, recordId } from "./plotlines";
import { fileRevision, isMissingFile, readRegularFile, vaultDataDirectory } from "./vault";

export const manuscriptCookie = "atlas-manuscript";
export const bundledDemo = { value: "bundled-demo", label: "Bundled demo" };
const defaultFilename = "manuscript.json";
const missingDirectory = "Set ATLAS_DATA_DIR in .env.local to the vault data folder.";

const readingScore = z.object({
  score: z.number().int().min(1).max(5),
  reason: z.string().trim().min(1),
  sceneIds: z.array(recordId).optional(),
});

const manuscriptSchema = z.object({
  title: z.string().trim().min(1),
  lastUpdate: z.object({
    at: z.iso.datetime({ offset: true }),
    git: z.object({
      hash: z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
      message: z.string(),
      workingTreeDirty: z.boolean(),
      fullCoverage: z.boolean(),
    }).optional(),
  }).optional(),
  sample: z.boolean().optional(),
  map: mapSchema.optional(),
  placeAliases: z.record(z.string().trim().min(1), z.array(z.string().trim().min(1))).optional(),
  placeDetails: z.record(recordId, placeDescriptionSchema.extend({ description: z.string().trim().min(1) })).optional(),
  glossary: z.array(z.object({
    id: recordId,
    term: z.string().trim().min(1),
    definition: z.string().trim().min(1),
    aliases: z.array(z.string().trim().min(1)).optional(),
    details: z.string().trim().min(1).optional(),
    visibleFromChapterId: recordId.optional(),
  })).optional(),
  plotlines: z.array(plotlineSchema).default([]),
  plotConnections: z.array(plotConnectionSchema).default([]),
  acts: z.array(z.object({
    id: recordId,
    title: z.string().trim().min(1),
    startChapterId: recordId,
    endChapterId: recordId,
  })).default([]),
  chapters: z.array(z.object({
    id: recordId,
    title: z.string().trim().min(1),
    summary: z.string(),
    wordCount: z.number().int().nonnegative().optional(),
    sourcePath: z.string().min(1).optional(),
    sourcePaths: z.array(z.string().min(1)).min(1).optional(),
    primaryLocationId: recordId.optional(),
    characterLocations: characterLocationsSchema.optional(),
    readingExperience: z.object({ tension: readingScore.optional(), pace: readingScore.optional() }).optional(),
  })),
  scenes: z.array(z.object({
    id: recordId,
    chapterId: recordId,
    title: z.string().trim().min(1),
    povId: z.string().optional(),
    characterIds: z.array(recordId),
    time: z.string().optional(),
    place: z.string().optional(),
    locationId: recordId.optional(),
    goal: z.string(),
    change: z.string(),
    readerNote: z.string(),
    excerpt: z.string().optional(),
  })),
  characters: z.array(z.object({
    id: recordId,
    name: z.string().trim().min(1),
    aliases: z.array(z.string().trim().min(1)).optional(),
    role: z.string(),
    startingSituation: z.string(),
    goal: z.string(),
    pressure: z.string(),
    latestState: z.string(),
    turningPoints: z.array(z.object({ sceneId: recordId, description: z.string() })),
  })),
});

export type Manuscript = z.infer<typeof manuscriptSchema>;
type ManuscriptResult = { data: Manuscript; filename: string; label: string; notes: NoteStore; sourcePath?: string; revision?: string } | { error: string };

function isMasterFilename(filename: string) {
  return !filename.startsWith(".") && !/[\\/]/.test(filename) &&
    /\.json$/i.test(filename) && !/\.notes\.json$/i.test(filename);
}

function checkLinks({ chapters, scenes, characters, plotlines, plotConnections, map, acts, glossary }: Manuscript) {
  const chapterOrder = new Map(chapters.map(({ id }, index) => [id, index]));
  if (glossary && new Set(glossary.map(({ id }) => id)).size !== glossary.length) return "Glossary IDs must be unique.";
  if (glossary?.some(({ visibleFromChapterId }) => visibleFromChapterId && !chapterOrder.has(visibleFromChapterId))) {
    return "A glossary entry references an unknown reveal chapter.";
  }
  const sceneIds = new Set(scenes.map(({ id }) => id));
  const sceneChapters = new Map(scenes.map(({ id, chapterId }) => [id, chapterId]));
  const characterIds = new Set(characters.map(({ id }) => id));

  if (chapterOrder.size !== chapters.length || sceneIds.size !== scenes.length ||
      characterIds.size !== characters.length) return "Chapter, scene, and character IDs must be unique within their lists.";

  const actsError = checkActs(acts, chapterOrder);
  if (actsError) return actsError;

  const locations = map?.locations ?? [];
  const locationIds = new Set(locations.map(({ id }) => id));
  if (locationIds.size !== locations.length) return "Map location IDs must be unique.";
  for (const chapter of chapters) {
    for (const score of [chapter.readingExperience?.tension, chapter.readingExperience?.pace]) {
      if (score?.sceneIds?.some((id) => sceneChapters.get(id) !== chapter.id)) {
        return `A reading estimate for "${chapter.title}" references a scene outside the chapter.`;
      }
    }
    if (chapter.primaryLocationId && !locationIds.has(chapter.primaryLocationId)) {
      return `Chapter "${chapter.title}" references an unknown primary location.`;
    }
    for (const [characterId, override] of Object.entries(chapter.characterLocations ?? {})) {
      if (!characterIds.has(characterId)) return `Chapter "${chapter.title}" has a map override for an unknown character.`;
      if (override.status === "at" && !locationIds.has(override.locationId)) {
        return `Chapter "${chapter.title}" has a map override for an unknown location.`;
      }
    }
  }

  for (const scene of scenes) {
    if (scene.locationId && !locationIds.has(scene.locationId)) return `Scene "${scene.title}" references an unknown map location.`;
    if (!chapterOrder.has(scene.chapterId)) return `Scene "${scene.title}" references an unknown chapter.`;
    if ((scene.povId && !characterIds.has(scene.povId)) || scene.characterIds.some((id) => !characterIds.has(id))) {
      return `Scene "${scene.title}" references an unknown character.`;
    }
  }
  for (const character of characters) {
    if (character.turningPoints.some(({ sceneId }) => !sceneIds.has(sceneId))) {
      return `A turning point for "${character.name}" references an unknown scene.`;
    }
  }
  const sceneOrder = new Map(chapters.flatMap(({ id }) => scenesInChapter(scenes, id))
    .map((scene, index) => [scene.id, index]));
  for (const plot of plotlines) {
    if (plot.characterIds?.some((id) => !characterIds.has(id))) {
      return `"${plot.title}" tags an unknown character.`;
    }
  }
  return checkPlotlines(plotlines, plotConnections, sceneOrder);
}

function checkActs(acts: Manuscript["acts"], chapterOrder: Map<string, number>) {
  if (new Set(acts.map(({ id }) => id)).size !== acts.length) return "Act IDs must be unique.";

  const assignedChapters = new Map<number, string>();
  for (const act of acts) {
    const start = chapterOrder.get(act.startChapterId);
    const end = chapterOrder.get(act.endChapterId);
    if (start === undefined || end === undefined) return `Act "${act.title}" references an unknown chapter.`;
    if (end < start) return `Act "${act.title}" ends before it starts.`;

    for (let index = start; index <= end; index++) {
      const other = assignedChapters.get(index);
      if (other !== undefined) return `Acts "${other}" and "${act.title}" overlap.`;
      assignedChapters.set(index, act.title);
    }
  }
}

export async function listManuscripts(): Promise<{ files: string[]; error?: string }> {
  const directory = vaultDataDirectory();
  if (!directory) return { files: [] };

  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile() && isMasterFilename(entry.name))
      .map((entry) => entry.name).sort((a, b) => a.localeCompare(b));
    return { files };
  } catch {
    return { files: [], error: "The vault data folder could not be opened." };
  }
}

export async function loadManuscript(filename: string): Promise<ManuscriptResult> {
  if (filename === bundledDemo.value) {
    return parseManuscript(demoManuscript, filename, bundledDemo.label, {
      path: path.join(process.cwd(), ".local", "lantern-archive.notes.json"),
      starterNotes: demoNotes,
    });
  }

  if (filename.startsWith(localManuscriptPrefix)) {
    const filePath = await rememberedManuscript(filename);
    return filePath ? readManuscriptFile(filePath, filename) : { error: "Browse for the manuscript again to reopen it." };
  }

  const directory = vaultDataDirectory();
  if (!directory) return { error: missingDirectory };
  if (!isMasterFilename(filename)) return { error: "Choose a manuscript JSON file." };
  return readManuscriptFile(path.join(directory, filename), filename);
}

export async function openSelectedManuscript(selectedPath: string): Promise<ManuscriptResult> {
  if (!path.isAbsolute(selectedPath) || !isMasterFilename(path.basename(selectedPath))) {
    return { error: "Choose a master JSON file. Revision notes are opened with the master." };
  }

  let filePath: string;
  try {
    filePath = await realpath(selectedPath);
  } catch {
    return { error: "The selected file could not be found or opened." };
  }

  const directory = vaultDataDirectory();
  const vaultPath = directory && await realpath(directory).catch(() => null);
  const filename = path.basename(filePath);
  const identifier = path.dirname(filePath) === vaultPath && isMasterFilename(filename)
    ? filename : localManuscriptId(filePath);
  const manuscript = await readManuscriptFile(filePath, identifier);
  if ("data" in manuscript && identifier.startsWith(localManuscriptPrefix)) {
    try {
      await rememberManuscript(filePath);
    } catch {
      return { error: "The app could not remember this selection. Check that the app directory is writable." };
    }
  }
  return manuscript;
}

async function readManuscriptFile(filePath: string, identifier: string): Promise<ManuscriptResult> {
  const label = path.basename(filePath);
  if (!isMasterFilename(label)) return { error: "Choose a master JSON file." };
  let source: string;
  try {
    source = await readRegularFile(filePath);
  } catch (error) {
    return { error: isMissingFile(error) ? `"${label}" was not found. Browse to reopen it if it moved.`
      : `"${label}" could not be read.` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { error: `"${label}" contains invalid JSON.` };
  }
  return parseManuscript(parsed, identifier, label, { path: filePath.slice(0, -5) + ".notes.json" }, filePath, fileRevision(source));
}

function parseManuscript(parsed: unknown, filename: string, label: string, notes: NoteStore, sourcePath?: string, revision?: string): ManuscriptResult {
  const result = manuscriptSchema.safeParse(parsed);
  if (!result.success) {
    const location = result.error.issues[0]?.path.join(".");
    return { error: location ? `"${label}" has invalid manuscript data at ${location}.`
      : `"${label}" has invalid manuscript data.` };
  }

  const linkError = checkLinks(result.data);
  if (linkError) return { error: linkError };

  return {
    data: result.data,
    filename,
    label,
    notes,
    sourcePath,
    revision,
  };
}

export const activeManuscript = cache(async () => {
  const store = await cookies();
  const initial = vaultDataDirectory() ? defaultFilename : bundledDemo.value;
  return loadManuscript(store.get(manuscriptCookie)?.value ?? initial);
});

export async function requireManuscript() {
  const manuscript = await activeManuscript();
  if ("error" in manuscript) redirect("/manuscripts");
  return manuscript;
}

export function scenesInChapter(scenes: Manuscript["scenes"], chapterId: string) {
  return scenes.filter((scene) => scene.chapterId === chapterId);
}

export function sceneLocation({ chapters, scenes }: Manuscript, sceneId: string) {
  const scene = scenes.find((entry) => entry.id === sceneId);
  if (!scene) return null;

  const chapterNumber = chapters.findIndex((entry) => entry.id === scene.chapterId) + 1;
  const sceneNumber = scenesInChapter(scenes, scene.chapterId).findIndex((entry) => entry.id === sceneId) + 1;
  return `Ch. ${chapterNumber}, Sc. ${sceneNumber}`;
}
