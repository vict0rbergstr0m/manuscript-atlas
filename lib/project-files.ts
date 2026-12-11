import "server-only";
import { readOptionalFile } from "./atomic-json";
import { analysisSchema, authorSchema, emptyAuthor, layerPaths, setupSchema } from "./schema/layers";
import { fileRevision, readRegularFile } from "./vault";

/** The raw contents of a project's files, read together. */
export async function readProjectFiles(masterPath: string) {
  const paths = layerPaths(masterPath);
  const [master, setup, author] = await Promise.all([
    readRegularFile(masterPath), readOptionalFile(paths.setup), readOptionalFile(paths.author),
  ]);
  return { master, setup, author, paths };
}

export type ProjectFiles = Awaited<ReturnType<typeof readProjectFiles>>;

/** A project is layered once it has a setup file, or its master says so. */
export function isLayered({ setup }: ProjectFiles, master: unknown) {
  return setup !== null || (master as { schemaVersion?: unknown } | null)?.schemaVersion === 2;
}

/** Changes whenever any file an edit depends on changes. */
export function projectRevision(files: ProjectFiles, layered: boolean) {
  return fileRevision(layered ? JSON.stringify([files.master, files.setup, files.author]) : files.master);
}

type Layer = "master" | "setup" | "author";

export class LayerError extends Error {
  constructor(readonly layer: Layer, readonly detail: "missing" | "json" | "data", readonly location = "") {
    super(`The ${layer} file has a problem: ${detail} ${location}`);
  }
}

export function parseLayers(files: ProjectFiles, master: unknown) {
  function check<T>(layer: Layer, schema: { safeParse(input: unknown): { success: true; data: T } |
    { success: false; error: { issues: { path: PropertyKey[] }[] } } }, input: unknown) {
    const result = schema.safeParse(input);
    if (!result.success) throw new LayerError(layer, "data", result.error.issues[0].path.join("."));
    return result.data;
  }
  function json(layer: Layer, source: string): unknown {
    try {
      return JSON.parse(source);
    } catch {
      throw new LayerError(layer, "json");
    }
  }
  if (files.setup === null) throw new LayerError("setup", "missing");
  return {
    setup: check("setup", setupSchema, json("setup", files.setup)),
    analysis: check("master", analysisSchema, master),
    author: files.author === null ? emptyAuthor() : check("author", authorSchema, json("author", files.author)),
  };
}
