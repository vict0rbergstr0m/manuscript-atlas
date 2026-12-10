import { activeManuscript, bundledDemo, listManuscripts } from "../../lib/manuscript";
import { ManuscriptPicker } from "./picker";
import { InitializeManuscript } from "./initialize";

export default async function ManuscriptsPage() {
  const [active, vault] = await Promise.all([activeManuscript(), listManuscripts()]);

  return (
    <>
      <header className="page-heading">
        <h1>Open manuscript</h1>
        <p className="lede">Start a project, open an existing master JSON, or try the demo.</p>
      </header>
      <InitializeManuscript />
      <section className="panel" aria-labelledby="manuscript-files">
        <h2 id="manuscript-files">Manuscripts</h2>
        {"filename" in active && <p className="muted">Currently open <strong>{active.label}</strong></p>}
        {"error" in active && active.error !== vault.error && <p className="error">{active.error}</p>}
        {vault.error && <p className="error">{vault.error}</p>}
        <ManuscriptPicker files={vault.files} demo={bundledDemo.value} active={"filename" in active ? active.filename : undefined} />
      </section>
    </>
  );
}
