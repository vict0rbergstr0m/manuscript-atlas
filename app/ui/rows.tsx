/** A line of a data page that opens to its details and tools. */
export function Row({ id, kind, summary, children }: {
  id: string;
  /** Styles the row, as in `data-kind="open"`. */
  kind?: string;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <details className="row" id={id} data-kind={kind}>
      <summary>{summary}</summary>
      <div className="row-body">{children}</div>
    </details>
  );
}
