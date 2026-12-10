import "server-only";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import demoManuscript from "../examples/lantern-archive.json";
import demoNotes from "../examples/lantern-archive.notes.json";
import type { NoteStore } from "./notes";
import { checkPlotlines, plotConnectionSchema, plotlineSchema, recordId } from "./plotlines";
import { isMissingFile, readRegularFile, vaultDataDirectory } from "./vault";

export const manuscriptCookie = "atlas-manuscript";
export const bundledDemo = { value: "bundled-demo", label: "Bundled demo" };
const defaultFilename = "manuscript.json";
const missingDirectory = "Set ATLAS_DATA_DIR in .env.local to the vault data folder.";

const manuscriptSchema = z.object({
  title: z.string().trim().min(1),
  sample: z.boolean().optional(),
  plotlines: z.array(plotlineSchema).default([]),
  plotConnections: z.array(plotConnectionSchema).default([]),
  chapters: z.array(z.object({
    id: recordId,
    title: z.string().trim().min(1),
    summary: z.string(),
    wordCount: z.number().int().nonnegative().optional(),
  })),
  scenes: z.array(z.object({
    id: recordId,
    chapterId: recordId,
    title: z.string().trim().min(1),
    povId: z.string().optional(),
    characterIds: z.array(recordId),
    time: z.string().optional(),
    place: z.string().optional(),
    goal: z.string(),
    change: z.string(),
    readerNote: z.string(),
    excerpt: z.string().optional(),
  })),
  characters: z.array(z.object({
    id: recordId,
    name: z.string().trim().min(1),
    role: z.string(),
    startingSituation: z.string(),
    goal: z.string(),
    pressure: z.string(),
    latestState: z.string(),
    turningPoints: z.array(z.object({ sceneId: recordId, description: z.string() })),
  })),
});

export type Manuscript = z.infer<typeof manuscriptSchema>;
type ManuscriptResult = { data: Manuscript; filename: string; label: string; notes: NoteStore } | { error: string };

function isMasterFilename(filename: string) {
  return !filename.startsWith(".") && !/[\\/]/.test(filename) &&
    filename.endsWith(".json") && !filename.endsWith(".notes.json");
}

function checkLinks({ chapters, scenes, characters, plotlines, plotConnections }: Manuscript) {
  const chapterIds = new Set(chapters.map(({ id }) => id));
  const sceneIds = new Set(scenes.map(({ id }) => id));
  const characterIds = new Set(characters.map(({ id }) => id));

  if (chapterIds.size !== chapters.length || sceneIds.size !== scenes.length ||
      characterIds.size !== characters.length) return "Chapter, scene, and character IDs must be unique within their lists.";

  for (const scene of scenes) {
    if (!chapterIds.has(scene.chapterId)) return `Scene "${scene.title}" references an unknown chapter.`;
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
  return checkPlotlines(plotlines, plotConnections, sceneOrder);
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

  const directory = vaultDataDirectory();
  if (!directory) return { error: missingDirectory };
  if (!isMasterFilename(filename)) return { error: "Choose a manuscript JSON file from the list." };

  let source: string;
  try {
    source = await readRegularFile(path.join(directory, filename));
  } catch (error) {
    return { error: isMissingFile(error) ? `"${filename}" was not found in the vault data folder.`
      : `"${filename}" could not be read from the vault data folder.` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { error: `"${filename}" contains invalid JSON.` };
  }
  return parseManuscript(parsed, filename, filename, { path: path.join(directory, `${filename.slice(0, -5)}.notes.json`) });
}

function parseManuscript(parsed: unknown, filename: string, label: string, notes: NoteStore): ManuscriptResult {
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
