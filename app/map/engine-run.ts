import { allowedArea, allowedZone, buildCity, buildWorld, canRouteRoad, conditionGaps, joinTarget, type Area, type CityMap, type MapInput, type World } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";

/** What the map engine runs on: the same code in the worker, and on the main thread when there is no worker. */
export type BuildRequest = { input: MapInput; cityId?: string; cityZoom?: number };
export type Built = { world: World; city: CityMap | null };

/** The questions about a solved world that the page asks while editing, each with the input it was looking at. */
export type Query =
  | { kind: "area"; input: MapInput; id: string }
  | { kind: "zone"; input: MapInput; id: string }
  | { kind: "gaps"; input: MapInput; id: string; x: number; y: number }
  | { kind: "join"; input: MapInput; x: number; y: number; drop?: { id: string; type: PlaceType } }
  | { kind: "route"; input: MapInput; from: string; to: string };
export type Answers = { area: Area | null; zone: { d: string; cells: number } | null; gaps: string[]; join: string | undefined; route: boolean };

export type EngineMessage = { id: number } & ({ op: "build"; request: BuildRequest } | { op: "ask"; query: Query });
export type EngineReply = { id: number } & ({ built: Built } | { answer: unknown } | { error: string });

export function build({ input, cityId, cityZoom }: BuildRequest): Built {
  return { world: buildWorld(input), city: cityId ? buildCity(input, cityId, cityZoom) : null };
}

export function answer<K extends Query["kind"]>(query: Extract<Query, { kind: K }>): Answers[K];
export function answer(query: Query): Answers[Query["kind"]] {
  switch (query.kind) {
    case "area": return allowedArea(query.input, query.id);
    case "zone": return allowedZone(query.input, query.id);
    case "gaps": return conditionGaps(query.input, query.id, query.x, query.y);
    case "join": return joinTarget(query.input, query.x, query.y, query.drop);
    case "route": return canRouteRoad(query.input, query.from, query.to);
  }
}
