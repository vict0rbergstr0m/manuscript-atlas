import { z } from "zod";

export const recordId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);

const description = z.string().trim().min(1);

export const plotlineSchema = z.object({
  id: recordId,
  title: description,
  category: description.max(80).optional(),
  characterIds: z.array(recordId).optional(),
  beats: z.array(z.object({
    sceneId: recordId,
    kind: z.enum(["start", "development", "turn", "resolution"]),
    summary: description,
  })).min(1),
});

export const plotConnectionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("crossover"),
    sceneId: recordId,
    plotIds: z.array(recordId).min(2),
    summary: description,
  }),
  z.object({
    kind: z.literal("merge"),
    sceneId: recordId,
    sourcePlotId: recordId,
    targetPlotId: recordId,
    summary: description,
  }),
]);

export type Plotline = z.infer<typeof plotlineSchema>;
export type PlotConnection = z.infer<typeof plotConnectionSchema>;

export function connectionPlots(connection: PlotConnection) {
  return connection.kind === "merge"
    ? [connection.sourcePlotId, connection.targetPlotId]
    : connection.plotIds;
}

export function checkPlotlines(plotlines: Plotline[], connections: PlotConnection[], sceneOrder: Map<string, number>) {
  const plots = new Map(plotlines.map((plot) => [plot.id, plot]));
  if (plots.size !== plotlines.length) return "Plotline IDs must be unique.";

  const terminalBeats = new Map<string, number>();
  const scenesByPlot = new Map<string, Set<string>>();
  for (const plot of plotlines) {
    const beats = new Set(plot.beats.map((beat) => beat.sceneId));
    if (beats.size !== plot.beats.length) return `"${plot.title}" has multiple beats for the same scene.`;
    if (plot.beats.some((beat) => !sceneOrder.has(beat.sceneId))) return `"${plot.title}" references an unknown scene.`;
    scenesByPlot.set(plot.id, beats);

    const ranks = plot.beats.map((beat) => sceneOrder.get(beat.sceneId)!);
    const first = Math.min(...ranks);
    const last = Math.max(...ranks);
    const start = plot.beats.find((beat) => beat.kind === "start");
    if (!start || sceneOrder.get(start.sceneId) !== first || plot.beats.filter((beat) => beat.kind === "start").length !== 1) {
      return `"${plot.title}" must have one start beat at its first scene.`;
    }
    const resolutions = plot.beats.filter((beat) => beat.kind === "resolution");
    if (resolutions.length > 1 || (resolutions[0] && sceneOrder.get(resolutions[0].sceneId) !== last)) {
      return `"${plot.title}" has a beat after its resolution.`;
    }
    if (resolutions[0]) terminalBeats.set(plot.id, last);
  }

  const merges = new Map<string, number>();
  for (const connection of connections) {
    const rank = sceneOrder.get(connection.sceneId);
    if (rank === undefined) return "A plot connection references an unknown scene.";
    const ids = connectionPlots(connection);
    if (new Set(ids).size !== ids.length) return "A plot connection must join distinct plotlines.";

    for (const id of ids) {
      const plot = plots.get(id);
      if (!plot) return `A plot connection references an unknown plotline "${id}".`;
      if (!scenesByPlot.get(id)?.has(connection.sceneId)) {
        return `"${plot.title}" needs a beat at the scene where its plot connection occurs.`;
      }
    }

    if (connection.kind === "merge") {
      const { sourcePlotId } = connection;
      const source = plots.get(sourcePlotId)!;
      if (merges.has(sourcePlotId)) return `"${source.title}" can merge into another plotline only once.`;
      if (source.beats.some((beat) => sceneOrder.get(beat.sceneId)! > rank)) {
        return `"${source.title}" has a beat after its merger.`;
      }
      merges.set(sourcePlotId, rank);
    }
  }

  for (const connection of connections) {
    if (connection.kind !== "merge") continue;
    const rank = sceneOrder.get(connection.sceneId)!;
    const targetMerge = merges.get(connection.targetPlotId);
    const targetEnd = terminalBeats.get(connection.targetPlotId);
    if ((targetMerge !== undefined && targetMerge <= rank) || targetEnd === rank) {
      return `"${plots.get(connection.targetPlotId)!.title}" must continue past the merger scene.`;
    }
  }
}
