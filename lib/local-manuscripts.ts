import "server-only";
import { execFile, type ExecFileException } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { readRegularFile, stateDirectory } from "./vault";

const run = promisify(execFile);
export const localManuscriptPrefix = "local-file:";
function registryDirectory() {
  return path.join(stateDirectory(), "manuscripts");
}

export async function chooseLocalPath(kind: "json" | "parent" | "chapters", initialDirectory?: string): Promise<string | null> {
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    throw new Error("The app has no desktop session for a file dialog.");
  }
  try {
    const options = kind === "chapters" ? ["--directory", "--title=Choose the chapter files folder"]
      : kind === "parent" ? ["--directory", "--title=Choose the parent folder for the Atlas project"]
      : ["--title=Open manuscript JSON", "--file-filter=JSON files | *.json *.JSON"];
    const { stdout } = await run("zenity", [
      "--file-selection",
      ...(initialDirectory ? [`--filename=${path.join(initialDirectory, path.sep)}`] : []),
      ...options,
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

export async function rememberedManuscriptIds() {
  const entries = await readdir(registryDirectory()).catch(() => []);
  return entries.filter((entry) => /^[0-9a-f]{64}$/.test(entry)).map((entry) => localManuscriptPrefix + entry);
}

function registryFile(filePath: string) {
  return path.join(registryDirectory(), localManuscriptId(filePath).slice(localManuscriptPrefix.length));
}

export async function rememberManuscript(filePath: string) {
  await writeRegistryFile(registryFile(filePath), filePath);
}

export async function rememberProjectSource(masterPath: string, directory: string) {
  await writeRegistryFile(`${registryFile(masterPath)}.source`, directory);
}

export async function rememberedProjectSource(masterPath: string) {
  return readRegistryPath(`${registryFile(masterPath)}.source`);
}

/** The text hash each chapter file had when the app last saw it, used to spot renamed files. */
export async function rememberFileHashes(masterPath: string, hashes: Record<string, string>) {
  await writeRegistryFile(`${registryFile(masterPath)}.hashes`, JSON.stringify(hashes));
}

export async function rememberedFileHashes(masterPath: string): Promise<Record<string, string>> {
  try {
    return JSON.parse(await readRegularFile(`${registryFile(masterPath)}.hashes`));
  } catch {
    return {};
  }
}

async function readRegistryPath(file: string) {
  try {
    const value = await readRegularFile(file);
    return path.isAbsolute(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

async function writeRegistryFile(destination: string, contents: string) {
  const registry = registryDirectory();
  const temporary = path.join(registry, `.${randomUUID()}.tmp`);
  await mkdir(registry, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporary, contents, { flag: "wx", mode: 0o600 });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function rememberedManuscript(identifier: string) {
  const name = identifier.slice(localManuscriptPrefix.length);
  if (!identifier.startsWith(localManuscriptPrefix) || !/^[0-9a-f]{64}$/.test(name)) return null;

  try {
    const filePath = await readRegularFile(path.join(registryDirectory(), name));
    if (path.isAbsolute(filePath) && localManuscriptId(filePath) === identifier) return filePath;
  } catch {
    // A moved or removed app directory requires the user to select the file again.
  }
  return null;
}
