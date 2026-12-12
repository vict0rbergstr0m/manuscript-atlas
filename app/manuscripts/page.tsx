import Link from "next/link";
import { activeManuscript, bundledDemo, listSavedProjects } from "../../lib/manuscript";
import { discoverProjects } from "../../lib/projects";
import { remoteStorage } from "../../lib/storage";
import { ProjectStatus } from "../project-status";
import { ManuscriptPicker } from "./picker";
import { ProjectList } from "./project-list";

export default async function ManuscriptsPage() {
  const remote = remoteStorage();
  const [active, saved, found] = await Promise.all([activeManuscript(), remote ? [] : listSavedProjects(), remote ? discoverProjects() : []]);

  return (
    <>
      <header className="page-heading">
        <h1>Open manuscript</h1>
        <p className="lede">Start a project, open an existing master JSON, or try the demo.</p>
      </header>
      {"data" in active && (
        <ProjectStatus upgradable={Boolean(active.sourcePath && !active.layers && active.data.chapters.length)} warnings={[]} />
      )}
      <section className="panel project-status" aria-labelledby="new-project">
        <p id="new-project">Start from your chapter folder. You choose the chapters and categories before any AI runs.</p>
        <Link href="/setup">New project</Link>
        {"data" in active && active.layers && <Link href="/setup?settings=1">Project settings</Link>}
      </section>
      <section className="panel" aria-labelledby="manuscript-files">
        <h2 id="manuscript-files">Manuscripts</h2>
        {"data" in active && <p className="muted">Currently open <strong>{active.data.title}</strong></p>}
        {"error" in active && <p className="error">{active.error}</p>}
        {remote
          ? <ProjectList projects={found} demo={bundledDemo.value} active={"sourcePath" in active ? active.sourcePath : undefined} />
          : <ManuscriptPicker previous={saved} demo={bundledDemo.value} active={"filename" in active ? active.filename : undefined} />}
      </section>
    </>
  );
}
