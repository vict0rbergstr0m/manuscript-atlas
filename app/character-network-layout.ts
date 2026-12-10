import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from "d3-force";
import type { CharacterNetworkData } from "../lib/character-network";

type Chapter = CharacterNetworkData["chapters"][number];
export type NetworkEdge = { id: string; a: string; b: string; chapters: Chapter[] };
type Person = CharacterNetworkData["characters"][number];
type SimulationNode = SimulationNodeDatum & { id: string };
export type Point = { x: number; y: number };

export function weight(count: number) {
  return Math.min(1, Math.log2(count) / 4);
}

export function chapterConnections(chapters: Chapter[]) {
  const pairs = new Map<string, NetworkEdge>();
  const mentioned = new Set<string>();
  for (const chapter of chapters) {
    const ids = chapter.characterIds ?? [];
    ids.forEach((id) => mentioned.add(id));
    for (const [index, a] of ids.entries()) {
      for (const b of ids.slice(index + 1)) {
        const id = `${a}:${b}`;
        const edge = pairs.get(id) ?? { id, a, b, chapters: [] };
        edge.chapters.push(chapter);
        pairs.set(id, edge);
      }
    }
  }
  return { mentioned, edges: [...pairs.values()].sort((a, b) => b.chapters.length - a.chapters.length || a.id.localeCompare(b.id)) };
}

export const graphWidth = 900;
export const graphHeight = 510;

export function networkLayout(characters: Person[], edges: NetworkEdge[]) {
  if (!characters.length) return new Map<string, Point>();
  const nodes: SimulationNode[] = characters.map(({ id }) => ({ id }));
  const links = edges.map(({ a, b, chapters }) => ({ source: a, target: b, weight: weight(chapters.length) }));
  const strength = characters.length > 35 ? -220 : -400;
  forceSimulation(nodes).stop()
    .force("center", forceCenter())
    .force("charge", forceManyBody().strength(strength))
    .force("collide", forceCollide(38).iterations(2))
    .force("link", forceLink<SimulationNode, typeof links[number]>(links).id(({ id }) => id)
      .distance(({ weight }) => 160 - 92 * weight)
      .strength(({ weight }) => (0.25 + 0.6 * weight) / Math.max(1, Math.sqrt(links.length / nodes.length))))
    .tick(225);

  const x = nodes.map((node) => node.x ?? 0);
  const y = nodes.map((node) => node.y ?? 0);
  const midX = (Math.min(...x) + Math.max(...x)) / 2;
  const midY = (Math.min(...y) + Math.max(...y)) / 2;
  const scale = Math.min(1.65, (graphWidth - 180) / (Math.max(...x) - Math.min(...x)),
    (graphHeight - 108) / (Math.max(...y) - Math.min(...y)));
  return new Map(nodes.map(({ id }, index) => [id, {
    x: graphWidth / 2 + (x[index] - midX) * scale,
    y: graphHeight / 2 + (y[index] - midY) * scale,
  }]));
}
