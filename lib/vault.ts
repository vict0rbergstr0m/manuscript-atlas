import "server-only";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { files } from "./storage";

/** Where the app keeps its own files (project registry, demo notes). */
export function stateDirectory() {
  const directory = process.env.ATLAS_STATE_DIR;
  return directory ? path.resolve(directory) : path.join(process.cwd(), ".local");
}

export function isMissingFile(error: unknown) {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

export const readRegularFile = (filePath: string) => files().readRequired(filePath);

/** A file that ships with the app, like the agent guides. It never lives in the project storage. */
export async function readBundledFile(...parts: string[]) {
  const file = await open(path.join(process.cwd(), ...parts), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

export function fileRevision(contents: string) {
  return createHash("sha256").update(contents).digest("hex");
}
