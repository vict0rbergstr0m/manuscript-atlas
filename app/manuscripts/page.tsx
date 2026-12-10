import { activeManuscript, bundledDemo, listSavedProjects } from "../../lib/manuscript";
import { ManuscriptPicker } from "./picker";
import { InitializeManuscript } from "./initialize";

export default async function ManuscriptsPage() {
  const [active, saved] = await Promise.all([activeManuscript(), listSavedProjects()]);

  return (
    <>
      <header className="page-heading">
        <h1>Open manuscript</h1>
        <p className="lede">Start a project, open an existing master JSON, or try the demo.</p>
      </header>
      <InitializeManuscript />
      <section className="panel" aria-labelledby="manuscript-files">
        <h2 id="manuscript-files">Manuscripts</h2>
        {"data" in active && <p className="muted">Currently open <strong>{active.data.title}</strong></p>}
        {"error" in active && <p className="error">{active.error}</p>}
        <ManuscriptPicker previous={saved} demo={bundledDemo.value} active={"filename" in active ? active.filename : undefined} />
      </section>
    </>
  );
}
