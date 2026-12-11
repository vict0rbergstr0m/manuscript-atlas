import type { ReactNode, SVGProps } from "react";
import { scaleBar, type World } from "../../lib/map-gen";
import { Bridges, curve, Glyphs, Houses, Labels, Markers, Sheet } from "./sheet";

/** The world as an inked sheet. `children` draw on top of the map, for rings and handles. */
export function GeneratedMap({ world, widthKm, children, ...rest }: {
  world: World; widthKm: number; children?: ReactNode;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "children">) {
  const coast = world.coast.map(({ points, closed }) => (closed ? curve.closed : curve.open)(points)).join("");
  return (
    <Sheet width={world.width} height={world.height} bar={scaleBar(widthKm)} {...rest}>
      {[0.05, 0.06, 0.07].map((opacity, index) => <path key={index} className="ht" opacity={opacity} d={world.areas.hill[index]} />)}
      <path className="ft" d={world.areas.forest} />
      <path className="mt" d={world.areas.marsh} />
      <path className="water" d={world.areas.water} />
      <path className="sh1" d={coast} />
      <path className="sh2" d={coast} />
      {world.rivers.map(({ points, width }, index) => <path key={index} className="river" strokeWidth={width} d={curve.basis(points)} />)}
      <path className="coast" d={coast} />
      {world.roads.map(({ points }, index) => <path key={index} className="road" d={curve.basis(points)} />)}
      <Bridges bridges={world.bridges} />
      {world.walls.map(({ placeId, kind, points }) => (
        <g key={placeId}>
          <path className={kind === "wall" ? "wall" : "pal"} d={curve.closed(points)} />
          {kind === "wall" && points.filter((_, index) => index % Math.max(1, Math.floor(points.length / 10)) === 0)
            .map(([x, y], index) => <circle key={index} className="tower" cx={x} cy={y} r="3.4" />)}
        </g>
      ))}
      <Houses houses={world.houses} />
      <Glyphs glyphs={world.glyphs} />
      <Markers markers={world.markers} />
      <Labels labels={world.labels} />
      {children}
    </Sheet>
  );
}
