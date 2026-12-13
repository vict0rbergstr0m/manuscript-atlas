import { memo, type ReactNode, type SVGProps } from "react";
import type { CityMap, Landmark } from "../../lib/map-gen";
import { curve, Glyphs, Labels, Markers, Sheet } from "./sheet";

const f = (v: number) => Math.round(v * 10) / 10;
const polys = (list: [number, number][][]) => list.map((pts) => `M${pts.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}Z`).join("");

/** A landmark from the ground up: cleared ground, lines, walls, buildings, towers, then trees. Roofs and cobbles are hatched patterns. */
const LandmarkShape = memo(function LandmarkShape({ landmark: l }: { landmark: Landmark }) {
  return (
    <g className={`lm lm-${l.kind}`} data-landmark={l.id}>
      {l.ground.map((points, index) => <path key={index} className="lm-ground" d={polys([points])} />)}
      {l.lines.map(({ kind, points, closed }, index) => <path key={index} className={`lm-${kind}`} d={`M${points.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}${closed ? "Z" : ""}`} />)}
      {l.dots.map(({ kind, x, y, r }, index) => <circle key={index} className={`lm-${kind}`} cx={x} cy={y} r={r} />)}
      {l.walls.map((points, index) => <g key={index}><path className="cwall" strokeWidth="5" d={polys([points])} /><path className="cwall2" strokeWidth="2" d={polys([points])} /></g>)}
      {l.buildings.map(({ kind, points }, index) => <path key={index} className={`lm-b lm-${kind}`} d={polys([points])} />)}
      {l.towers.map(({ x, y, r }, index) => <circle key={index} className="tower" cx={x} cy={y} r={r} />)}
      <Glyphs glyphs={l.trees} />
    </g>
  );
});

const CityLayer = memo(function CityLayer({ city }: { city: CityMap }) {
  const coast = city.coast.map(({ points, closed }) => (closed ? curve.closed : curve.open)(points)).join("");
  const wall = curve.closed(city.wall);
  const rivers = city.rivers.map(({ points, width }, index) => <path key={index} className="river" strokeWidth={width} d={curve.basis(points)} />);
  return (
    <>
      {[0.06, 0.07].map((opacity, index) => <path key={index} className="ht" opacity={opacity} d={city.areas.hill[index]} />)}
      {city.fields.map(({ points, pattern }, index) => <path key={index} className="fld" fill={`url(#fld${pattern})`} d={polys([points])} />)}
      <path className="water" d={city.areas.water} />
      {city.areas.lake && <path className="water lake" d={city.areas.lake} />}
      <path className="sh1" d={coast} />
      <path className="sh2" d={coast} />
      {!city.water && rivers}
      <path className="coast" d={coast} />
      {city.roads.map(({ points, junctionIndex }, index) => (
        <g key={index}><path className="croadE" d={curve.road(points, junctionIndex)} /><path className="croad" d={curve.road(points, junctionIndex)} /></g>
      ))}
      {city.piers.map(({ x, y, angle, scale }, index) => <rect key={index} className="pier" x="0" y="-3" width={30 * (scale ?? 1)} height="6" transform={`translate(${x} ${y}) rotate(${angle})`} />)}
      <path className="ground" fillRule="evenodd" d={[city.wall, ...city.holes].map((loop) => curve.closed(loop)).join("")} />
      {/* water the author chose runs over the ground, through the walls */}
      {city.water && rivers}
      {city.water?.quays.map((points, index) => <path key={`quay${index}`} className="wquay" d={curve.open(points)} />)}
      <path className="garden" d={polys(city.gardens)} />
      <path className="blk" d={polys(city.blocks)} />
      <path className="lot" d={city.lots.map(([a, b]) => `M${f(a[0])},${f(a[1])}L${f(b[0])},${f(b[1])}`).join("")} />
      {city.plan?.rings?.map((points, index) => (
        <g key={`ring${index}`}><path className="cringE" d={curve.basis(points)} /><path className="cring" d={curve.basis(points)} /></g>
      ))}
      {city.gates.map(({ street }, index) => street && (
        <g key={index}><path className="croadE" strokeWidth="11" d={curve.basis(street)} /><path className="croad" strokeWidth="8" d={curve.basis(street)} /></g>
      ))}
      {city.bridges.map(({ x, y, angle, scale }, index) => scale === undefined
        ? <rect key={index} className="pier" x="-12" y="-7" width="24" height="14" transform={`translate(${x} ${y}) rotate(${angle})`} />
        // an inked deck with a parapet along each side and a post at every corner
        : <g key={index} transform={`translate(${x} ${y}) rotate(${angle})`}>
          <rect className="bdeck" x={-12 * scale} y="-6" width={24 * scale} height="12" />
          <path className="bpara" d={`M${-12 * scale},-6H${12 * scale}M${-12 * scale},6H${12 * scale}`} />
          <path className="bpost" d={`M${-12 * scale},-8V8M${12 * scale},-8V8`} />
        </g>)}
      <Glyphs glyphs={city.glyphs} />
      {city.walled && city.plan?.wall === "palisade" && <>
        <path className="cpal" d={wall} />
        <path className="cpost" d={wall} />
        {city.gates.filter(({ landmark }) => !landmark).map(({ x, y, angle }, index) => (
          <g key={index} transform={`translate(${x} ${y}) rotate(${angle})`}>
            <rect className="gate" x="-4" y="-8" width="8" height="16" />
            <circle className="cpostcap" cy="-9" r="2.6" />
            <circle className="cpostcap" cy="9" r="2.6" />
          </g>
        ))}
      </>}
      {city.walled && city.plan?.wall !== "palisade" && <>
        {city.plan?.outer && <>
          <path className="owall" d={curve.closed(city.plan.outer.points)} />
          <path className="owall2" d={curve.closed(city.plan.outer.points)} />
          {city.plan.outer.towers.map(([x, y], index) => <circle key={index} className="tower" cx={x} cy={y} r="4.5" />)}
          {city.plan.outer.gates.map(({ x, y, angle }, index) => (
            <g key={index} transform={`translate(${x} ${y}) rotate(${angle})`}>
              <rect className="gate" x="-4" y="-7" width="8" height="14" />
              <circle className="tower" cy="-8.5" r="3.4" />
              <circle className="tower" cy="8.5" r="3.4" />
            </g>
          ))}
        </>}
        <path className="cwall" d={wall} />
        <path className="cwall2" d={wall} />
        {city.towers.map(([x, y], index) => <circle key={index} className="tower" cx={x} cy={y} r="7" />)}
        {city.gates.filter(({ landmark }) => !landmark).map(({ x, y, angle }, index) => (
          <g key={index} transform={`translate(${x} ${y}) rotate(${angle})`}>
            <rect className="gate" x="-7" y="-11" width="14" height="22" />
            <circle className="tower" cy="-13" r="6" />
            <circle className="tower" cy="13" r="6" />
          </g>
        ))}
      </>}
      {city.landmarks.map((landmark) => <LandmarkShape key={landmark.id} landmark={landmark} />)}
      {city.innerWalls.map(({ points, closed, gates, towers }, line) => {
        const d = (closed ? curve.closed : curve.open)(points);
        return (
        <g key={line}>
          <path className="iwall" d={d} />
          <path className="iwall2" d={d} />
          {towers.map(([x, y], index) => <circle key={index} className="tower" cx={x} cy={y} r="4.5" />)}
          {gates.map(({ x, y, angle }, index) => (
            <g key={index} transform={`translate(${x} ${y}) rotate(${angle})`}>
              <rect className="gate" x="-4" y="-7" width="8" height="14" />
              <circle className="tower" cy="-8.5" r="3.5" />
              <circle className="tower" cy="8.5" r="3.5" />
            </g>
          ))}
        </g>
        );
      })}
      <Markers markers={city.markers} ranks={city.ranks} />
      <Labels labels={city.labels} ranks={city.ranks} />
    </>
  );
});

/** A city as an inked sheet. `children` draw on top, for rings and handles. */
export function GeneratedCity({ city, children, ...rest }: {
  city: CityMap; children?: ReactNode;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "children">) {
  return (
    <Sheet width={city.width} height={city.height} {...rest}>
      <CityLayer city={city} />
      {children}
    </Sheet>
  );
}
