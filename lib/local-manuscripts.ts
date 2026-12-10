import "server-only";
import { execFile, type ExecFileException } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { readRegularFile } from "./vault";

const run = promisify(execFile);
export const localManuscriptPrefix = "local-file:";
const registry = path.join(process.cwd(), ".local", "manuscripts");

export async function chooseManuscriptFile(initialDirectory: string): Promise<string | null> {
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    throw new Error("The app has no desktop session for a file dialog.");
  }
  try {
    const { stdout } = await run("zenity", [
      "--file-selection",
      "--title=Open manuscript JSON",
      `--filename=${path.join(initialDirectory, path.sep)}`,
      "--file-filter=JSON files | *.json *.JSON",
    ], { encoding: "utf8" });
    return stdout.replace(/\r?\n$/, "") || null;
  } catch (error) {
    const { code, stderr } = error as ExecFileException & { stderr?: string };
    if (code === 1 && !/cannot open display/i.test(stderr ?? "")) return null;
    throw error;
  }
}

export function localManuscriptId(filePath: string) {
  return localManuscriptPrefix + createHash("sha256").update(filePath).digest("hex");
}

export async function rememberManuscript(filePath: string) {
  const name = localManuscriptId(filePath).slice(localManuscriptPrefix.length);
  const temporary = path.join(registry, `.${randomUUID()}.tmp`);
  await mkdir(registry, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporary, filePath, { flag: "wx", mode: 0o600 });
    await rename(temporary, path.join(registry, name));
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function rememberedManuscript(identifier: string) {
  const name = identifier.slice(localManuscriptPrefix.length);
  if (!identifier.startsWith(localManuscriptPrefix) || !/^[0-9a-f]{64}$/.test(name)) return null;

  try {
    const filePath = await readRegularFile(path.join(registry, name));
    if (path.isAbsolute(filePath) && localManuscriptId(filePath) === identifier) return filePath;
  } catch {
    // A moved or removed app directory requires the user to select the file again.
  }
  return null;
}
