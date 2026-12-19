"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Glyph } from "../../../lib/map-gen";
import { palette, paletteVars } from "../../../lib/map-style";
import { GeneratedCity } from "../generated-city";
import { cityCartouche } from "../city-title";
import { GeneratedMap } from "../generated-map";
import { drawGlyphs } from "../glyph-canvas";
import { HILL_VARIANTS, hillIcon, PEAK_VARIANTS, peakIcon, SNOW_FROM } from "../../../lib/map-style/peaks";
import { MapDefs } from "../map-defs";
import { useGrain } from "../grain";
import { HOVELS, PROPS, hovelIcon, landmarkIcon, propIcon } from "../../../lib/map-style/houses";
import "../town-sprites";
import { circleRing, vignette, type Kind } from "../../../lib/map-gen/vignette";
import { buildCoast, buildCountry, buildTypedCities, buildWalledCity } from "./scenes";

/** Width of every scene on screen, so screenshots of two versions line up. */
const SCENE_WIDTH = 1000;

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section style={{ margin: "0 0 2rem" }}><h2 style={{ margin: "0 0 .6rem", font: "600 1.1rem var(--serif, serif)" }}>{title}</h2>{children}</section>
);

function Swatches() {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(11rem, 1fr))", gap: ".35rem" }}>
      {Object.entries(paletteVars()).map(([name, value]) => (
        <div key={name} style={{ display: "flex", alignItems: "center", gap: ".4rem", fontSize: ".75rem" }}>
          <span style={{ width: "1.6rem", height: "1.6rem", flex: "none", background: value, border: "1px solid #0004", borderRadius: ".2rem" }} />
          <span><code>{name}</code><br />{value}</span>
        </div>
      ))}
    </div>
  );
}

/** Every `g-*` def of the page, found where `MapDefs` put them so the list cannot drift from the defs. */
function useGlyphIds() {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => { setIds(Array.from(document.querySelectorAll(".map-defs g[id^='g-']"), (element) => element.id)); }, []);
  return ids;
}

/** The glyphs through the sprite path of the canvas, at a resolution of `scale` device px per unit. */
function GlyphRow({ ids, scale, cell = 44, base = 0.5, size = 1 }: { ids: string[]; scale: number; cell?: number; base?: number; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = ids.length * cell, height = cell;
  useEffect(() => {
    const element = canvas.current, defs = document.querySelector(".map-defs");
    if (!element || !defs || !ids.length) return;
    element.width = width * scale;
    element.height = height * scale;
    const glyphs: Glyph[] = ids.map((icon, index) => ({ icon, x: index * cell + cell / 2, y: cell * base, scale: size }));
    drawGlyphs(element, [glyphs], defs, { x0: 0, y0: 0, x1: width, y1: height }, scale);
  }, [ids, scale, width, height, cell, base, size]);
  return <canvas ref={canvas} style={{ width, height, display: "block", background: palette.paper.base }} />;
}

function Glyphs() {
  const ids = useGlyphIds();
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: ".5rem" }}>
        {ids.map((id) => (
          <figure key={id} style={{ margin: 0, textAlign: "center", fontSize: ".65rem" }}>
            <div style={{ display: "flex", alignItems: "end", gap: ".3rem" }}>
              {[1, 3].map((zoom) => (
                <svg key={zoom} className="atlas-sheet" viewBox="-22 -22 44 44" width={44 * zoom} height={44 * zoom} style={{ background: palette.paper.base }} aria-hidden="true"><use href={`#${id}`} /></svg>
              ))}
            </div>
            <figcaption>{id}</figcaption>
          </figure>
        ))}
      </div>
      <h3 style={{ margin: "1rem 0 .3rem", fontSize: ".9rem" }}>Drawn through the canvas sprites: 1x, then 3x (compare with the rows above)</h3>
      <div style={{ overflowX: "auto" }}><GlyphRow ids={ids} scale={1} /><GlyphRow ids={ids} scale={3} /></div>
    </>
  );
}

/** Every mountain and hill variant, drawn through the sprite path: peaks of the three size classes, then the same with snow, then hills. */
function Relief() {
  const rows = useMemo(() => [
    Array.from({ length: PEAK_VARIANTS }, (_, n) => peakIcon(n)),
    Array.from({ length: PEAK_VARIANTS - SNOW_FROM }, (_, i) => peakIcon(SNOW_FROM + i, true)),
    Array.from({ length: HILL_VARIANTS }, (_, n) => hillIcon(n)),
  ], []);
  return <div style={{ overflowX: "auto" }}>{rows.map((ids, i) => <GlyphRow key={i} ids={ids} scale={3} cell={50} base={0.78} />)}</div>;
}

/** The hovels, their props and the village chapels, through the sprite path at 4x. */
function Hovels() {
  const ids = useMemo(() => [...Array.from({ length: HOVELS }, (_, n) => hovelIcon(n)), ...Array.from({ length: PROPS }, (_, n) => propIcon(n)), ...[0, 1, 2, 3].map((n) => landmarkIcon("chapel", n))], []);
  return <div style={{ overflowX: "auto" }}><GlyphRow ids={ids} scale={3} cell={60} base={0.7} size={6} /></div>;
}

/** Settlements as the world draws them (hamlet, village, town, city), several seeds each, zoomed in: shows the hovel layout and the outskirts mix. */
function Settlements() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cell = 70, rows: [Kind, number, number][] = [["hamlet", 100, 7], ["village", 500, 10.5], ["village", 900, 11], ["town", 5000, 16], ["city", 30000, 25]];
  useEffect(() => {
    const element = canvas.current, defs = document.querySelector(".map-defs");
    if (!element || !defs) return;
    const scale = 8, count = 4, width = cell * count, height = cell * rows.length;
    element.width = width * scale; element.height = height * scale;
    const glyphs: Glyph[] = [];
    rows.forEach(([kind, population, rMin], row) => {
      for (let k = 0; k < count; k++) {
        const ox = k * cell + cell / 2, oy = row * cell + cell / 2, ring = circleRing([ox, oy], rMin * 1.3, 28);
        for (const spot of vignette({ id: `lab-${kind}-${k}`, kind, population, seed: 5, ring, rMin: rMin * 1.3, at: [ox, oy], ok: () => true })) glyphs.push({ x: spot.x, y: spot.y, icon: spot.icon ?? "g-hut-v0", scale: spot.scale ?? 1, angle: spot.angle });
      }
    });
    drawGlyphs(element, [glyphs.sort((a, b) => a.y - b.y)], defs, { x0: 0, y0: 0, x1: width, y1: height }, scale);
  }, []);
  return <canvas ref={canvas} style={{ width: cell * 4 * 3.5, height: cell * rows.length * 3.5, display: "block", background: palette.paper.base }} />;
}

/** A scene at the lab's fixed width, laid out the way the workspace lays out a terrain. */
function Scene({ title, width, height, children }: { title: string; width: number; height: number; children: ReactNode }) {
  const grain = useGrain();
  return (
    <Section title={title}>
      <div className="map-terrain" style={{ position: "relative", width: SCENE_WIDTH, height: SCENE_WIDTH * height / width, "--grain": grain } as React.CSSProperties}>{children}</div>
    </Section>
  );
}

export function MapLab() {
  const [grey, setGrey] = useState(false), [painted, setPainted] = useState(true);
  const coast = useMemo(buildCoast, []), country = useMemo(buildCountry, []), city = useMemo(buildWalledCity, []), typedCities = useMemo(buildTypedCities, []);
  return (
    <main style={{ padding: "1rem 1.5rem", filter: grey ? "grayscale(1)" : undefined }}>
      <MapDefs />
      <h1 style={{ margin: "0 0 .5rem" }}>Map lab</h1>
      <label style={{ display: "block", marginBottom: "1rem" }}><input type="checkbox" checked={grey} onChange={(event) => setGrey(event.target.checked)} /> Greyscale, to check the value structure</label>
      <label style={{ display: "block", marginBottom: "1rem" }}><input type="checkbox" checked={painted} onChange={(event) => setPainted(event.target.checked)} /> Painted base and stained paper (off: the look before them)</label>
      <Section title="Palette"><Swatches /></Section>
      <Section title="Glyphs, at 1x and 3x"><Glyphs /></Section>
      <Section title="Peaks (small, medium, big), the same with snow, and hills"><Relief /></Section>
      <Section title="Hovels, props and chapels"><Hovels /></Section>
      <Section title="Settlements zoomed: hamlet, two villages, town, city"><Settlements /></Section>
      <Scene title="Coast, range, forest and rivers" width={coast.width} height={coast.height}><GeneratedMap world={coast} painted={painted} pixelScale={SCENE_WIDTH / coast.width} /></Scene>
      <Scene title="Dense country: towns, villages, lake, marsh, hills" width={country.width} height={country.height}><GeneratedMap world={country} painted={painted} pixelScale={SCENE_WIDTH / country.width} /></Scene>
      <Scene title="Walled city with districts and landmarks" width={city.width} height={city.height}><GeneratedCity city={city} title="Collis Regis" cartouche={cityCartouche(city, 1)} painted={painted} pixelScale={SCENE_WIDTH / city.width} alive /></Scene>
      {typedCities.map((typed, n) => <Scene key={n} title={n ? "The same city with its old town in ruins" : "The same city: a rich old town, a poor new town"} width={typed.width} height={typed.height}><GeneratedCity city={typed} title="Collis Regis" cartouche={cityCartouche(typed, 1)} painted={painted} pixelScale={SCENE_WIDTH / typed.width} alive /></Scene>)}
    </main>
  );
}
