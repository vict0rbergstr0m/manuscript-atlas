import { at, Track } from "./axis";

/** One small cell for each chapter. A chapter without scenes has not been analyzed, so it says nothing either way. */
export function Strip({ name, chapters, analysed, on, mentioned }: {
  name: string;
  chapters: { id: string; title: string }[];
  analysed: Set<string>;
  /** Scenes there, by chapter ID. */
  on: Map<string, number>;
  /** Chapters that only mention it. */
  mentioned?: Set<string>;
}) {
  const numbers = chapters.flatMap(({ id }, index) => on.has(id) ? [index + 1] : []);
  return (
    <span className="strip">
      <Track count={chapters.length} label={numbers.length ? `${name}: chapters ${numbers.join(", ")}` : `${name}: in no scene`}>
        {chapters.map(({ id, title }, index) => {
          const scenes = on.get(id);
          const [here, what] = scenes ? ["yes", scenes === 1 ? "1 scene" : `${scenes} scenes`]
            : mentioned?.has(id) ? ["mention", "Mentioned"]
              : analysed.has(id) ? ["no", "Not here"] : ["unknown", "Not analyzed"];
          return <i key={id} className="cell" data-here={here} style={at(index + 1)} data-tip={`${name}\nChapter ${index + 1}: ${title}\n${what}`} />;
        })}
      </Track>
    </span>
  );
}
