import { activeManuscript, bundledDemo, listManuscripts } from "../../lib/manuscript";
import { ManuscriptPicker } from "./picker";

export default async function ManuscriptsPage() {
  const [active, vault] = await Promise.all([activeManuscript(), listManuscripts()]);
  const choices = [bundledDemo, ...vault.files.map((file) => ({ value: file, label: file }))];

  return (
    <>
      <header className="page-heading">
        <h1>Open manuscript</h1>
        <p className="lede">Choose the bundled demo or open a manuscript from your vault.</p>
      </header>
      <section className="panel" aria-labelledby="manuscript-files">
        <h2 id="manuscript-files">Manuscripts</h2>
        {"filename" in active && <p className="muted">Currently open <strong>{active.label}</strong></p>}
        {"error" in active && active.error !== vault.error && <p className="error">{active.error}</p>}
        {vault.error && <p className="error">{vault.error}</p>}
        <ManuscriptPicker choices={choices} active={"filename" in active ? active.filename : undefined} />
      </section>
    </>
  );
}
