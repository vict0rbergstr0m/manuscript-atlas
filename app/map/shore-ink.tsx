import { memo } from "react";
import { RIPPLE_LEVELS, type Pt, type Shore } from "../../lib/map-gen";
import { curve } from "./sheet";

/**
 * The inked water of a world (see lib/map-gen/shore.ts): ripple lines under the coast, rivers as ribbons, the coast as a pen drew it. The path
 * data is made from the points once per ground (`key`) and kept, so an edit that leaves the ground alone does not build it again.
 */

const poly = (points: Pt[], closed = false) => points.length ? `M${points.map(([x, y]) => `${x},${y}`).join("L")}${closed ? "Z" : ""}` : "";

type Paths = {
  /** One path of ripples for each of `RIPPLE_LEVELS`. */ ripples: string[];
  river: string; banks: string;
  coast: string; shade: string; rim: string;
};
const built = new Map<string, Paths>();
function pathsOf(shore: Shore): Paths {
  const hit = built.get(shore.key);
  if (hit) return hit;
  const paths: Paths = {
    ripples: RIPPLE_LEVELS.map((level) => shore.ripples.filter((r) => r.level === level).map(({ points, closed }) => (closed ? curve.closed : curve.open)(points)).join("")),
    river: shore.rivers.map(({ fill }) => poly(fill, true)).join(""),
    banks: shore.rivers.map(({ banks }) => poly(banks[0]) + poly(banks[1])).join(""),
    coast: shore.coast.map(({ points, closed }) => poly(points, closed)).join(""),
    shade: shore.coast.map(({ shade }) => shade.map((shape) => poly(shape, true)).join("")).join(""),
    rim: shore.coast.map(({ rim, closed }) => poly(rim, closed)).join(""),
  };
  built.set(shore.key, paths);
  if (built.size > 4) built.delete(built.keys().next().value!);
  return paths;
}

/** The ripples over the water, nearest the shore first; each level is its own path, so it can be thinner and fainter than the one before. */
export const Ripples = memo(function Ripples({ shore }: { shore: Shore }) {
  const { ripples } = pathsOf(shore);
  return <>{ripples.map((d, level) => d && <path key={level} className={`rip rip-${level}`} d={d} />)}</>;
});

/** The rivers: a filled ribbon with a fine ink bank each side. */
export const InkRivers = memo(function InkRivers({ shore }: { shore: Shore }) {
  const { river, banks } = pathsOf(shore);
  return <><path className="rv-fill" d={river} /><path className="rv-bank" d={banks} /></>;
});

/** The coast: the pale rim of beach just inland, the line's heavier weight on the shores that face away from the light, then the line. */
export const InkCoastline = memo(function InkCoastline({ shore }: { shore: Shore }) {
  const { coast, shade, rim } = pathsOf(shore);
  return <><path className="coast-rim" d={rim} /><path className="coast-shade" d={shade} /><path className="coast" d={coast} /></>;
});
