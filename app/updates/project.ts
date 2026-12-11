import "server-only";
import { requireManuscript } from "../../lib/manuscript";

/** AI runs need the upgraded layout, where the author's files are separate from the analysis. */
export async function runProject() {
  const { filename, sourcePath, layers, data } = await requireManuscript();
  return layers && sourcePath ? { filename, masterPath: sourcePath, title: data.title }
    : { message: sourcePath ? "upgrade" as const : "demo" as const };
}
