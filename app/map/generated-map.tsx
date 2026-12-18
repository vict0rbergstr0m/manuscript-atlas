import { memo, useMemo, type ReactNode, type SVGProps } from "react";
import { labelBox, rhumbOrigin, seaLife, type Box, type Glyph, type World } from "../../lib/map-gen";
import { GlyphCanvas, type View } from "./glyph-canvas";
import { LifeCanvas } from "./life-canvas";
import { CLOSED, FogLayer, useFog, type ReaderView } from "./fog";
import type { Life } from "../../lib/map-gen/life";
import { lifeOf } from "../../lib/map-gen/life";
import { curve, Labels, Markers, Sheet } from "./sheet";
import { Fields, Roads, RoadBridges, Settlements } from "./town-ink";
import { InkCoastline, InkRivers, Ripples } from "./shore-ink";
import { usePaintedBase } from "./painted-base";
import "./water-sprites";
import "./relief-sprites";
import "./tree-sprites";
import "./town-sprites";
import { useSoftLayers, type SoftImage } from "./soft-layers";
import { Cartouche, Rhumbs, WorldFrame } from "./frame";
import "./sea-sprites";
import "./life-sprites";

/** A blurred layer's picture. Until it is made nothing shows, which is not told from a layer that is faint; where the browser cannot blur a canvas the shapes are drawn with the live filter. */
const Soft = ({ image }: { image: SoftImage | null | undefined }) =>
  image ? <image href={image.href} x={image.x} y={image.y} width={image.width} height={image.height} preserveAspectRatio="none" /> : null;

/** What the world is drawn with, under its houses and glyphs. It does not change while the view zooms or something is dragged, so it is not drawn again. */
const WorldBase = memo(function WorldBase({ world, borders, painted }: { world: World; borders: boolean; painted: boolean }) {
  const base = usePaintedBase(world, painted), soft = useSoftLayers(world, !painted);
  const coast = painted ? "" : world.coast.map(({ points, closed }) => (closed ? curve.closed : curve.open)(points)).join("");
  return (
    <>
      {borders && world.territories.map(({ id, kind, d, color }) => <path key={id} className="tint" data-kind={kind} fill={color} d={d} />)}
      {/* The sea's flat colour; in the painted base the depth glazes are over it. */}
      {painted && <path className="water" d={world.areas.water} />}
      {painted
        ? base && <image href={base.href} x={0} y={0} width={base.width} height={base.height} preserveAspectRatio="none" />
        : soft === null
          ? <g filter="url(#map-soft)">
            {world.areas.shade.dark.map((d, index) => <path key={index} className="sd" d={d} />)}
            {world.areas.shade.light.map((d, index) => <path key={index} className="sl" d={d} />)}
          </g>
          : <Soft image={soft?.shade} />}
      <Fields fields={world.fields} />
      {!painted && <>
        <path className="ft" d={world.areas.forest} />
        {soft === null ? <path className="fh" d={world.areas.forestHeart} filter="url(#map-soft)" /> : <Soft image={soft?.heart} />}
        <path className="fr" d={world.areas.forest} />
        <path className="mt" d={world.areas.marsh} />
      </>}
      {painted ? <>
        <Ripples shore={world.shore} />
        <InkRivers shore={world.shore} />
        <InkCoastline shore={world.shore} />
      </> : <>
        <path className="water" d={world.areas.water} />
        <path className="sh1" d={coast} />
        <path className="sh2" d={coast} />
        {world.rivers.map(({ points, width }, index) => <path key={index} className="river" strokeWidth={width} d={curve.basis(points)} />)}
        <path className="coast" d={coast} />
      </>}
      <Roads roads={world.roads} />
      {borders && world.borders.map(({ points, kind }, index) => <path key={index} className="bd" data-kind={kind} d={curve.open(points)} />)}
      <RoadBridges bridges={world.bridges} />
      <Settlements world={world} />
    </>
  );
});

/** Place markers and names, over the glyphs. */
const WorldTop = memo(function WorldTop({ world, borders, hidden }: { world: World; borders: boolean; hidden?: ReadonlySet<string> }) {
  const markers = useMemo(() => hidden?.size ? world.markers.filter(({ id }) => !hidden.has(id)) : world.markers, [world, hidden]);
  const labels = useMemo(() => {
    const shown = borders ? world.labels : world.labels.filter(({ kind }) => kind !== "realm" && kind !== "region");
    return hidden?.size ? shown.filter(({ id }) => !hidden.has(id)) : shown;
  }, [world, borders, hidden]);
  return (
    <>
      <Markers markers={markers} ranks={world.ranks} />
      <Labels labels={labels} ranks={world.ranks} />
    </>
  );
});

/** The world as an inked sheet. `children` draw on top of the map, for rings and handles. */
export function GeneratedMap({ world, borders = true, painted = true, view, pixelScale, cartouche, title, caption, kmPerPx, life = false, alive = false, zoom = 1, reader, traveller, children, ...rest }: {
  world: World; children?: ReactNode;
  /** The frame is always drawn. The cartouche stands where `cartouche` says (see `cartouchePlace`) when there is a `title` for it, with `caption` under it; `kmPerPx` sets the lengths of the frame's band. */
  cartouche?: Box; title?: string; caption?: string; kmPerPx?: number;
  /** The ships and sea creatures, and the rhumb lines they sail by. */
  life?: boolean;
  /** The moving life: carts, boats, birds and animals (see `LifeCanvas`). The ships then sail, in place of the still ones. `zoom` is the camera's, which says how much of it shows. */
  alive?: boolean; zoom?: number;
  /** The reading map: fog over what is not reached, and no names or markers for it (see fog.tsx). */
  reader?: ReaderView;
  /** The one traveller of a selected character's journey (see journey.tsx); it walks while `alive`. */
  traveller?: Life | null;
  /** The part of the sheet to draw the glyphs over (its units), and the screen px per unit; see `GlyphCanvas`. */
  view?: View; pixelScale?: number;
  /** Draw the realms' tints and borders. */
  borders?: boolean;
  /** The painted base and the stained paper; off, the sheet is drawn as before them (the lab's before and after). */
  painted?: boolean;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "children">) {
  // The houses are glyphs of g-house, under the rest.
  const houses = useMemo<Glyph[]>(() => world.houses.map(({ x, y, angle, scale = 1, icon = "g-house" }): Glyph => ({ x, y, angle, scale, icon })), [world]);
  // The ships and creatures keep to open sea, away from every name, marker and the cartouche; they are their own glyphs, so the world is not rebuilt to show or hide them.
  const avoid = useMemo<Box[]>(() => {
    if (!life && !alive) return [];
    const boxes: Box[] = world.labels.map(labelBox);
    for (const { x, y } of world.markers) boxes.push({ x0: x - 10, y0: y - 10, x1: x + 10, y1: y + 10 });
    if (cartouche) boxes.push(cartouche);
    return boxes;
  }, [world, life, alive, cartouche]);
  const sea = useMemo<Glyph[]>(() => life || alive ? seaLife(world, avoid) : [], [world, life, alive, avoid]);
  // With life the ships sail, so the still ones go; the serpents and whales stay where they are.
  const still = useMemo<Glyph[]>(() => !life ? [] : alive ? sea.filter(({ icon }) => !icon.startsWith("g-ship")) : sea, [sea, life, alive]);
  const layers = useMemo<Glyph[][]>(() => still.length ? [houses, world.glyphs, still] : [houses, world.glyphs], [houses, world.glyphs, still]);
  const moving = useMemo(() => alive ? lifeOf(world, sea, avoid) : null, [world, alive, sea, avoid]);
  const origin = useMemo(() => life ? rhumbOrigin(world) : null, [world, life]);
  const fog = useFog(world.width, world.height, reader?.holes, reader?.from ?? 0, reader?.chapter ?? 0);
  return (
    <>
      <Sheet width={world.width} height={world.height} plain={!painted} {...rest}><WorldBase world={world} borders={borders} painted={painted} />{origin && <Rhumbs origin={origin} width={world.width} height={world.height} />}</Sheet>
      <GlyphCanvas layers={layers} width={world.width} height={world.height} view={view} pixelScale={pixelScale} />
      {moving && pixelScale ? <LifeCanvas life={moving} width={world.width} height={world.height} view={view} pixelScale={pixelScale} zoom={zoom} reveal={reader ? fog.reveal ?? CLOSED : undefined} /> : null}
      {reader && <FogLayer canvas={fog.canvas} />}
      {alive && traveller && pixelScale ? <LifeCanvas life={traveller} width={world.width} height={world.height} view={view} pixelScale={pixelScale} zoom={zoom} /> : null}
      <Sheet width={world.width} height={world.height} paper={false} aria-hidden="true">
        <WorldTop world={world} borders={borders} hidden={reader?.hidden} />
        {cartouche && title && <Cartouche box={cartouche} title={title} subtitle={caption} />}
        <WorldFrame width={world.width} height={world.height} kmPerPx={kmPerPx} />
        {children}
      </Sheet>
    </>
  );
}
