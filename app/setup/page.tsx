import type { Metadata } from "next";
import Link from "next/link";
import { activeManuscript } from "../../lib/manuscript";
import { loadProjectSettings } from "../../lib/project-setup";
import { listFolders } from "../../lib/projects";
import { remoteStorage } from "../../lib/storage";
import { ChapterStatus } from "./chapter-status";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Project setup" };
export const dynamic = "force-dynamic";

async function settings(masterPath: string) {
  try {
    return await loadProjectSettings(masterPath);
  } catch (error) {
    console.error("Could not load project settings", error);
    return null;
  }
}

export default async function SetupPage({ searchParams }: PageProps<"/setup">) {
  const query = await searchParams;
  if (!query.settings) {
    const folders = remoteStorage() ? ["/", ...await listFolders()] : undefined;
    return (
      <>
        <header className="page-heading">
          <h1>New project</h1>
          <p className="lede">Set your chapters, categories, and guidance before any AI reads the book. Your manuscript files are only read.</p>
        </header>
        <SetupForm folders={folders} />
      </>
    );
  }

  const manuscript = await activeManuscript();
  const project = "data" in manuscript && manuscript.layers && manuscript.sourcePath
    ? await settings(manuscript.sourcePath) : null;
  return (
    <>
      <header className="page-heading">
        <h1>Project settings</h1>
        {"data" in manuscript && <p className="lede">{manuscript.data.title}</p>}
      </header>
      {project && "filename" in manuscript ? (
        <>
          {query.saved && <p className="panel project-status" role="status">Settings saved.</p>}
          <ChapterStatus key={`status-${project.revision}`} filename={manuscript.filename} project={project} />
          <SetupForm key={`${manuscript.filename}-${project.revision}`} filename={manuscript.filename} project={project} />
        </>
      ) : (
        <section className="panel">
          <p>Settings are for projects with their own setup file. Upgrade an older project first, or <Link href="/setup">start a new one</Link>.</p>
          <p><Link href="/">Back to the manuscript</Link></p>
        </section>
      )}
    </>
  );
}
