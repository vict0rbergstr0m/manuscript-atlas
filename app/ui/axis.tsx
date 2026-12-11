/** Tracks that share one column per chapter, so that rows line up under one header. */
type Chapters = { title: string }[];

const columns = (count: number) => ({ "--chapters": count }) as React.CSSProperties;

export function ChapterAxis({ chapters }: { chapters: Chapters }) {
  return (
    <span className="track axis" style={columns(chapters.length)} data-many={chapters.length > 32 ? true : undefined} data-dense={chapters.length > 12 ? true : undefined} aria-hidden="true">
      {chapters.map(({ title }, index) => (
        <span key={index} style={{ gridColumn: index + 1 }} data-tip={`Chapter ${index + 1}: ${title}`}>{index + 1}</span>
      ))}
    </span>
  );
}

/** Children are placed with `at()`. `label` describes the whole track to screen readers. */
export function Track({ count, label, children }: { count: number; label: string; children: React.ReactNode }) {
  return <span className="track" style={columns(count)} role="img" aria-label={label}>{children}</span>;
}

/** Grid placement from one chapter number through another. */
export const at = (from: number, through = from) => ({ gridColumn: `${from} / ${through + 1}` });
