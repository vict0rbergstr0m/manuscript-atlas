import { analysisSchema, authorSchema, categoryId, findCategory, setupSchema, type Author, type Category, type Setup } from "./layers";
import { chapterFiles } from "./merge";
import type { Manuscript } from "./manuscript";

export type UpgradeFolder = {
  /** The chapter folder, relative to the master. */
  chapterFolder: string;
  /** Markdown files in that folder, relative to the master. */
  files: string[];
};
export type UpgradeChoices = {
  /** Chapter ID to the file picked for a chapter that names none. */
  picks: Record<string, string>;
  protect: boolean;
};

const clean = (file: string) => file.replace(/^(\.\/)+/, "").normalize("NFC");

/** Files in the chapter folder that no chapter names. */
export function unreferencedFiles(master: Manuscript, files: string[]) {
  const used = new Set(master.chapters.flatMap(chapterFiles).map(clean));
  return files.filter((file) => !used.has(clean(file)));
}

function categoriesFrom(master: Manuscript) {
  const categories: Category[] = [];
  for (const { category } of master.plotlines) {
    const name = category?.trim();
    if (!name || categories.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) continue;
    categories.push({ id: categoryId(name, categories.map(({ id }) => id)), name, description: "" });
  }
  return categories;
}

export function previewUpgrade(master: Manuscript, folder: UpgradeFolder) {
  return {
    chapterFolder: folder.chapterFolder,
    chapters: master.chapters.map((chapter) => ({ id: chapter.id, title: chapter.title, files: chapterFiles(chapter) })),
    unconfirmed: unreferencedFiles(master, folder.files),
    categories: categoriesFrom(master),
    counts: {
      chapters: master.chapters.length,
      scenes: master.scenes.length,
      characters: master.characters.length,
      plotlines: master.plotlines.length,
      glossary: master.glossary?.length ?? 0,
      mapLocations: master.map?.locations.length ?? 0,
      placeDescriptions: Object.keys(master.placeDetails ?? {}).length,
      chaptersWithMapOverrides: master.chapters.filter(({ characterLocations }) => characterLocations).length,
      placeAliases: Object.keys(master.placeAliases ?? {}).length,
      taggedPlots: master.plotlines.filter(({ category, characterIds }) => category || characterIds?.length).length,
    },
  };
}

export type UpgradePreview = ReturnType<typeof previewUpgrade>;

/**
 * Splits a valid v1 master into the three v2 files. `raw` is the parsed JSON itself, so fields the
 * app does not know about stay in the master.
 */
export function buildUpgrade(raw: Manuscript, folder: UpgradeFolder, choices: UpgradeChoices):
  { setup: Setup; author: Author; analysis: Manuscript & { schemaVersion: 2; analysis: { chapters: object } } } {
  const master = structuredClone(raw);
  const unused = new Set(unreferencedFiles(master, folder.files));
  const picked = new Set<string>();
  const categories = categoriesFrom(analysisSchema.parse(raw));
  const characterLocations: Author["characterLocations"] = {};

  const chapters = master.chapters.map((chapter) => {
    const files = [...chapterFiles(chapter)];
    const pick = choices.picks[chapter.id];
    if (!files.length && pick) {
      if (!unused.has(pick)) throw new Error(`"${pick}" is not a free file in the chapter folder.`);
      if (picked.has(pick)) throw new Error(`"${pick}" was picked for two chapters.`);
      picked.add(pick);
      files.push(pick);
    }
    if (chapter.characterLocations) {
      characterLocations[chapter.id] = chapter.characterLocations;
      delete chapter.characterLocations;
    }
    return { id: chapter.id, title: chapter.title, files };
  });

  const overrides: Author["overrides"] = {};
  for (const plot of master.plotlines ?? []) {
    if (plot.category) plot.category = findCategory(categories, plot.category)?.id ?? plot.category;
    if (!choices.protect) continue;
    const fields: Author["overrides"][string] = {};
    if (plot.category) fields.category = { value: plot.category, aiWas: plot.category };
    if (plot.characterIds?.length) fields.characterIds = { value: [...plot.characterIds], aiWas: [...plot.characterIds] };
    if (Object.keys(fields).length) overrides[`plot:${plot.id}`] = fields;
  }

  const author = authorSchema.parse({
    schemaVersion: 2,
    overrides,
    map: master.map,
    placeDetails: master.placeDetails ?? {},
    characterLocations,
    // Protected data stays in the master too, so the agent keeps its IDs. Your copy wins.
    ...(choices.protect ? {
      added: { glossary: master.glossary ?? [] },
      placeAliases: master.placeAliases ?? {},
    } : {}),
  });
  delete master.map;
  delete master.placeDetails;

  const setup = setupSchema.parse({
    schemaVersion: 2,
    title: master.title,
    chapterFolder: folder.chapterFolder,
    chapters,
    categories,
  });
  return { setup, author, analysis: { ...master, schemaVersion: 2, analysis: { chapters: {} } } };
}
