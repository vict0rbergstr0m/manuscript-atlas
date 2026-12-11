import { connectionPlots, type PlotConnection } from "./schema/plotlines";
import { scenesInChapter, type Manuscript } from "./schema/manuscript";

export const beatLabels = { start: "Start", development: "Development", turn: "Turn", resolution: "Resolution" };
type Kind = keyof typeof beatLabels;
/** Which beat gives a chapter its mark when it holds several. */
const weight: Kind[] = ["development", "turn", "start", "resolution"];

/** Each plotline by chapter, for the list of plots. */
export function plotRows(data: Manuscript) {
  const scenes = new Map(data.chapters.flatMap(({ id }, index) => scenesInChapter(data.scenes, id)
    .map((scene) => [scene.id, { chapter: index + 1, title: scene.title }] as const))
    .map(([id, scene], rank) => [id, { ...scene, rank }]));
  const titles = new Map(data.plotlines.map(({ id, title }) => [id, title]));

  return data.plotlines.map((plot) => {
    const beats = plot.beats.filter(({ sceneId }) => scenes.has(sceneId))
      .sort((a, b) => scenes.get(a.sceneId)!.rank - scenes.get(b.sceneId)!.rank);
    const connections = data.plotConnections.filter((connection) => connectionPlots(connection).includes(plot.id));
    const meets = (connection: PlotConnection) => {
      const others = connectionPlots(connection).filter((id) => id !== plot.id).map((id) => titles.get(id) ?? id).join(" and ");
      if (connection.kind === "crossover") return `Crosses ${others}`;
      return connection.sourcePlotId === plot.id ? `Merges into ${others}` : `${others} merges in`;
    };
    const numbers = [...new Set(beats.map(({ sceneId }) => scenes.get(sceneId)!.chapter))];
    const marks = numbers.map((chapter) => {
      const here = beats.filter(({ sceneId }) => scenes.get(sceneId)!.chapter === chapter);
      const links = connections.filter(({ sceneId }) => scenes.get(sceneId)?.chapter === chapter);
      return {
        chapter,
        kind: weight[Math.max(...here.map(({ kind }) => weight.indexOf(kind)))],
        link: links.some(({ kind }) => kind === "merge") ? "merge" : links.length ? "crossover" : undefined,
        beats: here.map(({ sceneId, kind, summary }) => ({ kind, summary, scene: scenes.get(sceneId)!.title })),
        links: links.map(meets),
      };
    });
    const from = numbers[0] ?? 1;
    const to = numbers.at(-1) ?? from;
    const merger = connections.find((connection) => connection.kind === "merge" && connection.sourcePlotId === plot.id);
    const resolved = beats.at(-1)?.kind === "resolution";
    return {
      plot,
      marks,
      from,
      to,
      /** The chapter its line runs to: an open plot runs to the end of the book. */
      end: merger || resolved ? to : data.chapters.length,
      state: merger?.kind === "merge" ? `merged into ${titles.get(merger.targetPlotId) ?? merger.targetPlotId}` : resolved ? "resolved" : "open",
    };
  });
}

export type PlotRow = ReturnType<typeof plotRows>[number];
