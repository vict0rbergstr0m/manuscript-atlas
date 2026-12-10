import "server-only";
import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { rememberedProjectSource, rememberedPromptSource, rememberPromptSource } from "./local-manuscripts";
import { isMissingFile, readRegularFile } from "./vault";

const initialName = "Initial.md";
const updateName = "Update.md";
const guideName = "Agent guide.md";

export async function projectPromptFiles(source: string, chapters: string, master: string) {
  const guide = await readRegularFile(path.join(process.cwd(), "docs", "manuscript-agent-guide.md"));
  const folder = path.dirname(master);
  const guidePath = path.join(folder, guideName);

  function handoff(phase: "Initial" | "Update") {
    const prompt = guide.match(new RegExp(`^\\*\\*${phase}\\*\\*\\s*\\n> (.+)$`, "m"))?.[1];
    if (!prompt) throw new Error(`The agent guide is missing its ${phase} prompt.`);
    return [
      prompt,
      "",
      `Manuscript source: ${JSON.stringify(source)}`,
      `Chapter files folder: ${JSON.stringify(chapters)}`,
      `Master JSON: ${JSON.stringify(master)}`,
      `Agent guide: ${JSON.stringify(guidePath)}`,
      "",
    ].join("\n");
  }

  const initial = handoff("Initial");
  const files = [
    { file: path.join(folder, initialName), contents: initial },
    { file: path.join(folder, updateName), contents: handoff("Update") },
    { file: guidePath, contents: `${guide.replace(/\[([^\]]+)\]\(\.\.\/[^)]+\)/g, "$1").trimEnd()}\n` },
  ];
  return { initial, files };
}

async function recoverPromptSource(master: string) {
  const folder = path.dirname(master);
  for (const name of [initialName, updateName]) {
    try {
      const contents = await readRegularFile(path.join(folder, name));
      function field(label: string): unknown {
        const prefix = `${label}: `;
        const line = contents.split(/\r?\n/).find((text) => text.startsWith(prefix));
        return line ? JSON.parse(line.slice(prefix.length)) : undefined;
      }
      if (field("Master JSON") !== master || field("Agent guide") !== path.join(folder, guideName)) continue;
      const source = field("Manuscript source");
      if (typeof source === "string" && path.isAbsolute(source) && path.extname(source).toLowerCase() === ".md") return source;
    } catch {
      // Older projects may have only one usable prompt.
    }
  }
}

async function refreshFile(file: string, contents: string) {
  try {
    if (await readRegularFile(file) === contents) return;
  } catch (error) {
    if (!isMissingFile(error)) throw error;
  }

  const temporary = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, contents, { flag: "wx", mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function refreshProjectPrompts(master: string) {
  try {
    // The setup registry distinguishes initialized projects from masters opened with Browse for JSON.
    const chapters = await rememberedProjectSource(master);
    if (!chapters) return;
    const savedSource = await rememberedPromptSource(master);
    const source = savedSource ?? await recoverPromptSource(master);
    if (!source) return;
    const { files } = await projectPromptFiles(source, chapters, master);
    const results = await Promise.allSettled(files.map(({ file, contents }) => refreshFile(file, contents)));
    for (const result of results) {
      if (result.status === "rejected") console.error("Could not refresh a generated agent prompt", result.reason);
    }
    if (!savedSource) await rememberPromptSource(master, source);
  } catch (error) {
    // Prompt files may be temporarily unavailable while the project itself is still readable.
    console.error("Could not refresh the open project's agent prompts", error);
  }
}
