import Link from "next/link";

export function ProjectStatus({ upgradable, warnings, stale, decisions = 0, missing = 0 }: {
  upgradable: boolean; warnings: string[]; stale?: string; decisions?: number; missing?: number;
}) {
  return (
    <>
      {upgradable && (
        <aside className="panel project-status" aria-label="Upgrade available">
          <p>This project keeps your edits in the same file the AI rewrites. Upgrading stores them separately, and is needed for AI runs.</p>
          <Link href="/upgrade">Upgrade project</Link>
        </aside>
      )}
      {stale && (
        <aside className="panel project-status" aria-label="Analysis out of date">
          <p>{stale}</p>
          <Link href="/updates">Go to Updates</Link>
        </aside>
      )}
      {missing > 0 && (
        <aside className="panel project-status" aria-label="Chapter files not found">
          <p>{missing === 1 ? "1 chapter can't find its file" : `${missing} chapters can't find their file`}, perhaps because it was renamed.</p>
          <Link href="/setup?settings=1#chapter-text">Fix in Project settings</Link>
        </aside>
      )}
      {decisions > 0 && (
        <aside className="panel project-status" aria-label="Your edits need a look">
          <p>{decisions === 1 ? "One of your edits needs" : `${decisions} of your edits need`} a decision.</p>
          <Link href="/edits">Review your changes</Link>
        </aside>
      )}
      {warnings.length > 0 && (
        <details className="panel project-status">
          <summary>Project data notes ({warnings.length})</summary>
          <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </details>
      )}
    </>
  );
}
