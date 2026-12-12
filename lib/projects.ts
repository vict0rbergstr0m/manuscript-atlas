import "server-only";
import path from "node:path";
import { layerPaths, layerSuffixes } from "./schema/layers";
import { files, type PathStorage } from "./storage";

export const projectFolderName = "Manuscript Atlas";
/** Folders below the root that are looked through: the book folder, its project folder and a run folder's parents are at most this deep. */
const maxDepth = 4;
const skipped = new Set(["runs", "history", "node_modules"]);
const searched = (name: string) => !name.startsWith(".") && !skipped.has(name.toLowerCase());

export type FoundProject = { title: string; path: string; folder: string; chapters?: number };

/** The folders below `root` worth looking in (not hidden, run, history or package folders), with what they hold. Needs one list per folder. */
async function scan(store: PathStorage, root: string, depth = 0): Promise<{ folder: string; names: Set<string>; folders: string[] }[]> {
  const entries = await store.list(root);
  const names = new Set(entries.filter(({ kind }) => kind === "file").map(({ name }) => name));
  const folders = entries.filter(({ kind, name }) => kind === "folder" && searched(name)).map(({ path: folder }) => folder);
  const below = depth < maxDepth ? await Promise.all(folders.map((folder) => scan(store, folder, depth + 1))) : [];
  return [{ folder: root, names, folders }, ...below.flat()];
}

/**
 * The Atlas projects under `root`: every `<name>.setup.json` next to its `<name>.json` master, and a lone `manuscript.json` in a
 * `Manuscript Atlas` folder (a project from before layers). Hidden folders, `runs/`, `history/` and `node_modules/` are skipped, and
 * folders more than four levels down. Sorted by title. A master that cannot be read is left out.
 */
export async function discoverProjects(root = "/", store: PathStorage = files()): Promise<FoundProject[]> {
  const masters: { path: string; folder: string; setup?: string }[] = [];
  for (const { folder, names } of await scan(store, root)) {
    const [setupSuffix] = layerSuffixes;
    const layered = [...names].filter((name) => name.endsWith(setupSuffix) && names.has(`${name.slice(0, -setupSuffix.length)}.json`))
      .map((name) => path.join(folder, `${name.slice(0, -setupSuffix.length)}.json`));
    for (const master of layered) masters.push({ path: master, folder, setup: layerPaths(master).setup });
    if (!layered.length && path.basename(folder) === projectFolderName && names.has("manuscript.json")) {
      masters.push({ path: path.join(folder, "manuscript.json"), folder });
    }
  }
  const found = await Promise.all(masters.map(async ({ path: master, folder, setup }): Promise<FoundProject | null> => {
    try {
      const data = JSON.parse(await store.readText(master) ?? "");
      if (typeof data?.title !== "string" || !data.title.trim()) return null;
      const count = (value: unknown) => Array.isArray(value) ? value.length : undefined;
      const chapters = setup ? count(JSON.parse(await store.readText(setup) ?? "null")?.chapters) : count(data.chapters);
      return { title: data.title, path: master, folder, ...(chapters === undefined ? {} : { chapters }) };
    } catch {
      return null;
    }
  }));
  return found.flatMap((entry) => entry ? [entry] : []).sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
}

/** Folders a new project's chapters or location can be chosen from: the ones discovery searches, without the project folders and the root. */
export async function listFolders(root = "/", store: PathStorage = files()) {
  return (await scan(store, root)).map(({ folder }) => folder).filter((folder) => folder !== root && path.basename(folder) !== projectFolderName).sort();
}
