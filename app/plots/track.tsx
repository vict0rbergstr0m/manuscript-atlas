import { beatLabels, type PlotRow } from "../../lib/plot-rows";
import { at, Track } from "../ui/axis";

/** A plotline along the chapters: where its beats are, how it ends, and where it meets other plots. */
export function PlotTrack({ row, chapters }: { row: PlotRow; chapters: { title: string }[] }) {
  const { plot, marks, from, to, end } = row;
  const label = `${plot.title}: ${marks.map((mark) => `chapter ${mark.chapter} ${mark.beats.map(({ kind }) => beatLabels[kind]).join(", ")}`).join("; ")}. ${row.state}`;
  return (
    <Track count={chapters.length} label={label}>
      {to > from && <span className="plot-line" style={at(from, to)} />}
      {end > to && <span className="plot-line" data-open style={at(to + 1, end)} />}
      {marks.map((mark) => (
        <span key={mark.chapter} className="plot-mark" style={at(mark.chapter)} data-link={mark.link}
          data-tip={[`Chapter ${mark.chapter}: ${chapters[mark.chapter - 1].title}`,
            ...mark.beats.map((beat) => `${beatLabels[beat.kind]} · ${beat.scene}\n${beat.summary}`), ...mark.links].join("\n")}>
          <i data-kind={mark.kind} />
        </span>
      ))}
    </Track>
  );
}

export function PlotKey() {
  return (
    <ul className="story-key" aria-label="Key">
      {(["start", "development", "turn", "resolution"] as const).map((kind) => (
        <li key={kind}><span className="plot-mark"><i data-kind={kind} /></span>{beatLabels[kind]}</li>
      ))}
      <li><span className="plot-mark" data-link="crossover"><i /></span>Crossover</li>
      <li><span className="plot-mark" data-link="merge"><i /></span>Merge</li>
      <li><span className="plot-line" data-open />Still open</li>
    </ul>
  );
}
