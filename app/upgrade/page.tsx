import type { Metadata } from "next";
import path from "node:path";
import Link from "next/link";
import { requireManuscript } from "../../lib/manuscript";
import { listFolders } from "../../lib/projects";
import { remoteStorage } from "../../lib/storage";
import { loadUpgradePreview, UpgradeError } from "../../lib/upgrade-project";
import { UpgradeForm } from "./upgrade-form";

export const metadata: Metadata = { title: "Upgrade project" };
export const dynamic = "force-dynamic";

async function preview(masterPath: string) {
  try {
    return { plan: await loadUpgradePreview(masterPath) };
  } catch (error) {
    if (!(error instanceof UpgradeError)) console.error("Could not preview the upgrade", error);
    return { message: error instanceof UpgradeError ? error.message : "The upgrade preview could not be prepared." };
  }
}

export default async function UpgradePage() {
  const { filename, sourcePath, layers, data } = await requireManuscript();
  const result = layers ? { message: "This project is already upgraded." }
    : sourcePath ? await preview(sourcePath) : { message: "The bundled demo cannot be upgraded." };

  // On a server there is no file dialog, so the folder field suggests the folders of the bucket.
  const folders = remoteStorage() ? ["/", ...await listFolders()] : undefined;

  return (
    <>
      <header className="page-heading">
        <h1>Upgrade project</h1>
        <p className="lede">{data.title}</p>
      </header>
      {"plan" in result && result.plan && sourcePath
        ? <UpgradeForm key={result.plan.revision} filename={filename} folder={path.dirname(sourcePath)}
            master={path.basename(sourcePath)} plan={result.plan} folders={folders} />
        : <section className="panel"><p>{result.message}</p><p><Link href="/">Back to the manuscript</Link></p></section>}
    </>
  );
}
