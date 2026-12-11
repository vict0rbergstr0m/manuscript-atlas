import { scenesInChapter, type Manuscript } from "./manuscript";
import { brokenParents } from "./place-types";
import { connectionPlots, type PlotConnection } from "./plotlines";

/**
 * Repairs everything `validateManuscript` would reject, in place, so the merged view always opens.
 * Raw agent output is still checked strictly; this only touches the merged copy.
 */
export function pruneReferences(data: Manuscript, warnings: string[]) {
  function unique<T extends { id: string }>(records: T[], kind: string) {
    const seen = new Set<string>();
    return records.filter(({ id }) => {
      if (!seen.has(id)) return Boolean(seen.add(id));
      warnings.push(`A second ${kind} with the ID "${id}" is hidden.`);
      return false;
    });
  }
  data.chapters = unique(data.chapters, "chapter");
  data.characters = unique(data.characters, "character");
  const chapterOrder = new Map(data.chapters.map(({ id }, index) => [id, index]));
  data.scenes = unique(data.scenes, "scene").filter((scene) => {
    if (chapterOrder.has(scene.chapterId)) return true;
    warnings.push(`Scene "${scene.title}" is hidden because its chapter is not in the project.`);
    return false;
  });
  const characterIds = new Set(data.characters.map(({ id }) => id));
  if (data.map) data.map.locations = unique(data.map.locations, "map location");
  // One location at a time, so breaking a loop in one place leaves the rest of it nested.
  for (let broken = brokenParents(data.map?.locations ?? []); broken.size; broken = brokenParents(data.map!.locations)) {
    const location = data.map!.locations.find(({ id }) => broken.has(id))!;
    warnings.push(`Location "${location.name}" lay inside a missing place or inside itself, so it now stands on its own.`);
    delete location.parentId;
  }
  const locationIds = new Set(data.map?.locations.map(({ id }) => id));
  for (const location of data.map?.locations ?? []) {
    if (!location.conditions) continue;
    const kept = location.conditions.filter(({ to }) => to !== location.id && locationIds.has(to));
    if (kept.length === location.conditions.length) continue;
    warnings.push(`Location "${location.name}" had a condition about a missing place, so it was dropped.`);
    if (kept.length) location.conditions = kept;
    else delete location.conditions;
  }
  const sceneChapters = new Map(data.scenes.map(({ id, chapterId }) => [id, chapterId]));

  function knownCharacters(ids: string[], owner: string) {
    const kept = [...new Set(ids)].filter((id) => characterIds.has(id));
    if (ids.some((id) => !characterIds.has(id))) warnings.push(`${owner} referred to a missing character.`);
    return kept.length === ids.length ? ids : kept;
  }

  if (data.glossary) {
    data.glossary = unique(data.glossary, "glossary entry");
    for (const entry of data.glossary) {
      if (!entry.visibleFromChapterId || chapterOrder.has(entry.visibleFromChapterId)) continue;
      // Reveal at the end rather than from the start, to avoid spoilers.
      const last = data.chapters.at(-1)?.id;
      if (last) entry.visibleFromChapterId = last;
      else delete entry.visibleFromChapterId;
      warnings.push(`Glossary entry "${entry.term}" had a missing reveal chapter, so it now appears at the end.`);
    }
  }

  const assigned = new Set<number>();
  data.acts = unique(data.acts, "act").filter((act) => {
    const start = chapterOrder.get(act.startChapterId);
    const end = chapterOrder.get(act.endChapterId);
    if (start === undefined || end === undefined || end < start) {
      warnings.push(`Act "${act.title}" is hidden because its chapter range no longer exists.`);
      return false;
    }
    const range = Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
    if (range.some((index) => assigned.has(index))) {
      warnings.push(`Act "${act.title}" is hidden because it overlaps another act.`);
      return false;
    }
    for (const index of range) assigned.add(index);
    return true;
  });

  for (const chapter of data.chapters) {
    for (const score of [chapter.readingExperience?.tension, chapter.readingExperience?.pace]) {
      if (!score?.sceneIds?.some((id) => sceneChapters.get(id) !== chapter.id)) continue;
      score.sceneIds = score.sceneIds.filter((id) => sceneChapters.get(id) === chapter.id);
      warnings.push(`A reading estimate for "${chapter.title}" referred to a missing scene.`);
    }
    if (chapter.primaryLocationId && !locationIds.has(chapter.primaryLocationId)) {
      delete chapter.primaryLocationId;
      warnings.push(`Chapter "${chapter.title}" referred to a missing primary location.`);
    }
    for (const [characterId, override] of Object.entries(chapter.characterLocations ?? {})) {
      if (characterIds.has(characterId) && (override.status !== "at" || locationIds.has(override.locationId))) continue;
      delete chapter.characterLocations![characterId];
      warnings.push(`Chapter "${chapter.title}" had a map override for a missing character or location.`);
    }
  }

  for (const scene of data.scenes) {
    if (scene.locationId && !locationIds.has(scene.locationId)) {
      delete scene.locationId;
      warnings.push(`Scene "${scene.title}" referred to a missing map location.`);
    }
    if (scene.povId && !characterIds.has(scene.povId)) {
      delete scene.povId;
      warnings.push(`Scene "${scene.title}" had a missing point-of-view character.`);
    }
    scene.characterIds = knownCharacters(scene.characterIds, `Scene "${scene.title}"`);
  }
  for (const character of data.characters) {
    if (!character.turningPoints.some(({ sceneId }) => !sceneChapters.has(sceneId))) continue;
    character.turningPoints = character.turningPoints.filter(({ sceneId }) => sceneChapters.has(sceneId));
    warnings.push(`A turning point for "${character.name}" referred to a missing scene.`);
  }

  const order = new Map(data.chapters.flatMap(({ id }) => scenesInChapter(data.scenes, id))
    .map((scene, index) => [scene.id, index]));
  data.plotlines = unique(data.plotlines, "plotline").filter((plot) => {
    if (plot.characterIds) plot.characterIds = knownCharacters(plot.characterIds, `Plotline "${plot.title}"`);
    const seen = new Set<string>();
    const beats = plot.beats.filter(({ sceneId }) => order.has(sceneId) && !seen.has(sceneId) && Boolean(seen.add(sceneId)));
    if (beats.length !== plot.beats.length) warnings.push(`Plotline "${plot.title}" had beats for missing or repeated scenes.`);
    if (!beats.length) {
      warnings.push(`Plotline "${plot.title}" is hidden because none of its scenes remain.`);
      return false;
    }
    const ranks = beats.map(({ sceneId }) => order.get(sceneId)!);
    const first = Math.min(...ranks);
    const last = Math.max(...ranks);
    let changed = false;
    plot.beats = beats.map((beat) => {
      const rank = order.get(beat.sceneId)!;
      const kind = rank === first ? "start"
        : beat.kind === "start" || (beat.kind === "resolution" && rank !== last) ? "development" : beat.kind;
      if (kind === beat.kind) return beat;
      changed = true;
      return { ...beat, kind };
    });
    if (changed) warnings.push(`Plotline "${plot.title}" had its start or resolution beat adjusted.`);
    return true;
  });

  pruneConnections(data, order, warnings);
  pruneStory(data, order, warnings);
}

function pruneConnections(data: Manuscript, order: Map<string, number>, warnings: string[]) {
  const plots = new Map(data.plotlines.map((plot) => [plot.id, plot]));
  const present = (id: string, sceneId: string) => Boolean(plots.get(id)?.beats.some((beat) => beat.sceneId === sceneId));
  const merged = new Set<string>();
  let kept = data.plotConnections.flatMap((connection): PlotConnection[] => {
    const { sceneId } = connection;
    const rank = order.get(sceneId);
    if (rank !== undefined && connection.kind === "crossover") {
      const plotIds = [...new Set(connection.plotIds)].filter((id) => present(id, sceneId));
      if (plotIds.length === connection.plotIds.length && plotIds.length >= 2) return [connection];
      if (plotIds.length >= 2) {
        warnings.push("A plot crossover lost a missing plotline.");
        return [{ ...connection, plotIds }];
      }
    } else if (rank !== undefined && connection.kind === "merge") {
      const ids = connectionPlots(connection);
      const source = plots.get(connection.sourcePlotId);
      if (new Set(ids).size === ids.length && ids.every((id) => present(id, sceneId)) && source &&
          !merged.has(source.id) && source.beats.every((beat) => order.get(beat.sceneId)! <= rank)) {
        merged.add(source.id);
        return [connection];
      }
    }
    warnings.push("A plot connection is hidden because its scene or plotlines no longer fit.");
    return [];
  });

  // A merger's target has to continue past it. Dropping one merger can free another.
  for (;;) {
    const mergeRank = new Map(kept.flatMap((entry) => entry.kind === "merge"
      ? [[entry.sourcePlotId, order.get(entry.sceneId)!] as const] : []));
    const broken = kept.findIndex((entry) => {
      if (entry.kind !== "merge") return false;
      const rank = order.get(entry.sceneId)!;
      const targetMerge = mergeRank.get(entry.targetPlotId);
      const resolution = plots.get(entry.targetPlotId)!.beats.find((beat) => beat.kind === "resolution");
      return (targetMerge !== undefined && targetMerge <= rank) ||
        (resolution !== undefined && order.get(resolution.sceneId) === rank);
    });
    if (broken === -1) break;
    kept = kept.filter((_, index) => index !== broken);
    warnings.push("A plot merger is hidden because its target plotline no longer continues.");
  }
  data.plotConnections = kept;
}

function pruneStory(data: Manuscript, scenes: Map<string, number>, warnings: string[]) {
  const characters = new Set(data.characters.map(({ id }) => id));
  const once = <T extends { id: string }>(list: T[]) => [...new Map(list.map((entry) => [entry.id, entry])).values()];
  if (data.threads) {
    data.threads = once(data.threads).filter((thread) => {
      if (!scenes.has(thread.openedSceneId)) {
        warnings.push(`Thread "${thread.title}" is hidden because the scene that opens it is gone.`);
        return false;
      }
      if (thread.closedSceneId && !scenes.has(thread.closedSceneId)) {
        delete thread.closedSceneId;
        warnings.push(`Thread "${thread.title}" referred to a missing closing scene.`);
      }
      return true;
    });
  }
  if (data.facts) {
    data.facts = once(data.facts);
    for (const fact of data.facts) {
      if (fact.readerSceneId && !scenes.has(fact.readerSceneId)) {
        delete fact.readerSceneId;
        warnings.push(`The fact "${fact.fact}" referred to a missing scene.`);
      }
      const knows = fact.knows.filter(({ characterId, sceneId }) => characters.has(characterId) && (!sceneId || scenes.has(sceneId)));
      if (knows.length !== fact.knows.length) warnings.push(`The fact "${fact.fact}" referred to a missing character or scene.`);
      fact.knows = knows;
    }
  }
  if (data.objects) {
    data.objects = once(data.objects);
    for (const object of data.objects) {
      let broken = false;
      object.events = object.events.flatMap((event) => {
        const holder = !event.holderId || characters.has(event.holderId);
        if (scenes.has(event.sceneId) && holder) return [event];
        broken = true;
        if (!scenes.has(event.sceneId) || !event.state) return [];
        return [{ sceneId: event.sceneId, state: event.state }];
      });
      if (broken) warnings.push(`Object "${object.name}" referred to a missing character or scene.`);
    }
  }
}
