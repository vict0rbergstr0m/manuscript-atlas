import { activeManuscript, listManuscripts } from "../../lib/manuscript";
import { ManuscriptPicker } from "./picker";

export default async function ManuscriptsPage() {
  const [active, options] = await Promise.all([activeManuscript(), listManuscripts()]);

  return (
    <>
      <header className="page-heading">
        <h1>Open manuscript</h1>
        <p className="lede">Choose a master JSON from the vault’s manuscript data folder.</p>
      </header>
      <section className="panel" aria-labelledby="vault-files">
        <h2 id="vault-files">Vault files</h2>
        {"filename" in active && <p className="muted">Currently open <strong>{active.filename}</strong></p>}
        {"error" in active && active.error !== options.error && <p className="error">{active.error}</p>}
        {options.error && <p className="error">{options.error}</p>}
        {options.files.length > 0 ? (
          <ManuscriptPicker files={options.files} active={"filename" in active ? active.filename : undefined} />
        ) : !options.error && <p className="muted">Add a manuscript JSON file to the vault data folder, then refresh.</p>}
      </section>
    </>
  );
}
