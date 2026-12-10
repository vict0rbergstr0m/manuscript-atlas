import "server-only";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

export function vaultDataDirectory() {
  const directory = process.env.ATLAS_DATA_DIR;
  return directory && path.isAbsolute(directory) ? directory : null;
}

export function isMissingFile(error: unknown) {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

export async function readRegularFile(filePath: string) {
  const file = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error("Expected a regular file.");
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

export function fileRevision(contents: string) {
  return createHash("sha256").update(contents).digest("hex");
}
