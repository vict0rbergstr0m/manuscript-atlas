import { palette, paletteVars } from "../../lib/map-style";

/** The ploughed-field patterns round a city. */
const fields = [
  { id: "fld0", turn: 20, size: 6, ...palette.field.a, stroke: 1 },
  { id: "fld1", turn: -50, size: 6, ...palette.field.b, stroke: 1 },
  { id: "fld2", turn: 80, size: 7, ...palette.field.c, stroke: 0.8 },
];

/** The glyphs, patterns and filters every sheet draws with. Render it once per page; sheets refer to it by ID.
 * Glyphs carry their colours as attributes: a stylesheet rule with an ancestor in its selector does not reach inside a <use>. */
export function MapDefs() {
  const ink = palette.ink.base, parch = palette.paper.base, hatch = { stroke: palette.rock.shadow, strokeWidth: 0.7, fill: "none", strokeLinecap: "round" as const };
  return (
    <>
    {/* The palette as custom properties on the page, for the stylesheet rules of every sheet and the icons in lists. */}
    <style>{`:root{${Object.entries(paletteVars()).map(([name, value]) => `${name}:${value}`).join(";")}}`}</style>
    <svg width="0" height="0" className="atlas-sheet map-defs" aria-hidden="true">
      <defs>
        {fields.map(({ id, turn, size, fill, line, stroke }) => (
          <pattern key={id} id={id} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform={`rotate(${turn})`}>
            <rect width={size} height={size} fill={fill} />
            <path d={`M0 ${size / 2}H${size}`} stroke={line} strokeWidth={stroke} />
          </pattern>
        ))}
        {/* Landmarks of a city: roofs hatched in ink, cobbles, turf. */}
        <pattern id="lm-roof-dark" width="3.4" height="3.4" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect width="3.4" height="3.4" fill={palette.roof.dark} /><path d="M0 1.7H3.4" stroke={ink} strokeWidth=".8" /></pattern>
        <pattern id="lm-roof" width="4.2" height="4.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><rect width="4.2" height="4.2" fill={palette.roof.light} /><path d="M0 2.1H4.2" stroke={ink} strokeWidth=".6" strokeOpacity=".8" /></pattern>
        <pattern id="lm-cobble" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill={palette.cobble.base} /><circle cx="1.8" cy="1.8" r=".7" fill={palette.cobble.dot} /><circle cx="5.3" cy="5.2" r=".7" fill={palette.cobble.dot} /><circle cx="5.2" cy="1.2" r=".45" fill={palette.cobble.dotLight} /><circle cx="1.2" cy="5.4" r=".45" fill={palette.cobble.dotLight} /></pattern>
        {/* A city's paving: a few stones scattered, faint. */}
        <pattern id="city-stipple" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="2.6" cy="3.1" r=".5" fill={palette.cobble.dot} fillOpacity=".3" /><circle cx="9.1" cy="1.7" r=".4" fill={palette.cobble.dot} fillOpacity=".24" /><circle cx="6.4" cy="8.2" r=".5" fill={palette.cobble.dot} fillOpacity=".3" /><circle cx="11.5" cy="10.6" r=".4" fill={palette.cobble.dot} fillOpacity=".22" /><circle cx="1.4" cy="11" r=".4" fill={palette.cobble.dot} fillOpacity=".24" /></pattern>
        <pattern id="lm-turf" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill={palette.turf.base} /><path d="M2 3L2.6 1.6M2.6 3L3.2 1.7M6.2 7.4L6.8 6M7 7.4L7.5 6.1" stroke={palette.turf.blade} strokeWidth=".7" strokeLinecap="round" /></pattern>
        {/* As tall as a sheet can be; the sheet itself clips to its own height. */}
        <clipPath id="map-clip"><rect width="1000" height="2000" /></clipPath>
        {/* Soft edge for the hillshade, where a browser cannot blur a canvas (see soft-layers.ts). */}
        <filter id="map-soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="4" /></filter>
        {/* Trees: a light crown, a darker shade on the south-east (the hillshade's light is north-west), an ink outline, a short trunk. Broadleaf in three crowns, conifers narrow and broad, a shrub. */}
        <g id="g-tree-b1"><path d="M0 3V7.5" stroke={ink} strokeWidth="1" /><path d="M-5.5 0C-7-5-3-8.5 0-8C3-8.5 7-5 5.5 0C5 2.5 2 3.5 0 3.5C-2 3.5-5 2.5-5.5 0Z" fill={palette.forest.b1.lit} /><path d="M1-8C4-8 7-4.5 5.5 0C5 2.5 2 3.5 0 3.5C3.5 2 4.5-3 1-8Z" fill={palette.forest.b1.shade} /><path d="M-5.5 0C-7-5-3-8.5 0-8C3-8.5 7-5 5.5 0C5 2.5 2 3.5 0 3.5C-2 3.5-5 2.5-5.5 0Z" fill="none" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree-b2"><path d="M0 3.5V7.5" stroke={ink} strokeWidth="1" /><path d="M-6 1C-8.5-1-6.5-4-4.5-4C-5-7.5-1.5-9 0-7.5C2-9.5 5.5-8 5-4.5C7.5-4 8.5-0.5 6 1.5C5 3.5 2 4 0 3.5C-2 4-5 3.5-6 1Z" fill={palette.forest.b2.lit} /><path d="M2-8.5C5-8 6-6 5-4.5C7.5-4 8.5-0.5 6 1.5C5 3.5 2 4 0 3.5C4 2.5 4.5-3 2-8.5Z" fill={palette.forest.b2.shade} /><path d="M-6 1C-8.5-1-6.5-4-4.5-4C-5-7.5-1.5-9 0-7.5C2-9.5 5.5-8 5-4.5C7.5-4 8.5-0.5 6 1.5C5 3.5 2 4 0 3.5C-2 4-5 3.5-6 1Z" fill="none" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree-b3"><path d="M0 3V7.5" stroke={ink} strokeWidth="1" /><path d="M-4-1C-5.5-6-2.5-11 0-11C2.5-11 5.5-6 4-1C3.5 2 1.5 3 0 3C-1.5 3-3.5 2-4-1Z" fill={palette.forest.b3.lit} /><path d="M.5-11C4-10 5.5-6 4-1C3.5 2 1.5 3 0 3C3 1 3.5-6 .5-11Z" fill={palette.forest.b3.shade} /><path d="M-4-1C-5.5-6-2.5-11 0-11C2.5-11 5.5-6 4-1C3.5 2 1.5 3 0 3C-1.5 3-3.5 2-4-1Z" fill="none" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree-c1"><path d="M0 3.5V8" stroke={ink} strokeWidth="1" /><path d="M0-11L3.8-3H1.8L4.5 3.5H-4.5L-1.8-3H-3.8Z" fill={palette.forest.c1.lit} /><path d="M0-11L3.8-3H1.8L4.5 3.5H0Z" fill={palette.forest.c1.shade} /><path d="M0-11L3.8-3H1.8L4.5 3.5H-4.5L-1.8-3H-3.8Z" fill="none" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree-c2"><path d="M0 5.5V8.5" stroke={ink} strokeWidth="1" /><path d="M0-10L4-4H2L6 1.5H3L7 5.5H-7L-3 1.5H-6L-2-4H-4Z" fill={palette.forest.c2.lit} /><path d="M0-10L4-4H2L6 1.5H3L7 5.5H0Z" fill={palette.forest.c2.shade} /><path d="M0-10L4-4H2L6 1.5H3L7 5.5H-7L-3 1.5H-6L-2-4H-4Z" fill="none" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree-s"><path d="M0 3V4.5" stroke={ink} strokeWidth="1" /><path d="M-5 3C-7 0-5-3-2.5-2.5C-2-5 2-5 2.5-2.5C5.5-3 7 0 5 3Z" fill={palette.forest.shrub.lit} /><path d="M2.5-2.5C5.5-3 7 0 5 3H0C3.5 2.5 4-.5 2.5-2.5Z" fill={palette.forest.shrub.shade} /><path d="M-5 3C-7 0-5-3-2.5-2.5C-2-5 2-5 2.5-2.5C5.5-3 7 0 5 3Z" fill="none" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree"><use href="#g-tree-c1" /></g>
        <g id="g-tree2"><use href="#g-tree-b1" /></g>
        {/* Mountains: parchment, ink outline, hatching down the east flank (the shadow side), a snow line on the tall one. */}
        <g id="g-peak1"><path d="M-13 6L-6-3L-4-2L-1-13L4-5L6-6L13 6Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M1-7L3.5-3M2.5-4.5L6 1M4.5-2.5L8.5 4M7 0L10.5 5" {...hatch} /></g>
        <g id="g-peak2"><path d="M-15 6L-8-7L-5-4L-1-12L2-6L5-11L9-4L10-5L15 6Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-0.5-8L1.5-3M5-7L7-2M2.5-3.5L5.5 3M7.5-1L10.5 4M-2-5L0 0" {...hatch} /></g>
        <g id="g-peak3"><path d="M-9 6L-5-2L-3-4L0-17L3.5-8L5-9L10 6Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-2.5-11L-1-9.3L0.3-11L1.8-9.3L3-10.8" stroke={ink} strokeWidth=".8" fill="none" strokeLinecap="round" strokeLinejoin="round" /><path d="M1.5-7L3-2M3-4.5L6 2M5-2L8 4.5M6.5 0L9 5" {...hatch} /></g>
        <g id="g-peak4"><path d="M-17 6L-10-2L-7-3L-1-9L3-5L7-7L11-1L13-2L17 6Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M1-4L3 0M4-2L6.5 3M7.5-5L9.5-1M9-1.5L12 4M-1-6L1 -1" {...hatch} /></g>
        <g id="g-peak"><use href="#g-peak1" /></g>
        {/* Hills: a soft bump with a few strokes on its right. */}
        <g id="g-hill1"><path d="M-10 3Q-4-7 1-5.5Q6-6 10 3Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M3-2.5L4.3 0M5.5-2L7 1" {...hatch} /></g>
        <g id="g-hill2"><path d="M-11 3Q-8-3-5-3.5Q-3-4.5-1-3Q2-8 6-6Q9-4 11 3Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M3.5-3L5 0M6-3L7.5 0.5M8-1.5L9 1" {...hatch} /></g>
        <g id="g-hill3"><path d="M-12 3Q-6-4.5 0-4Q6-4.5 12 3Z" fill={palette.rock.lit} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M2-2L3.3 0.8M4.5-2.2L6 0.8M7-1.2L8 1" {...hatch} /></g>
        <g id="g-hill"><use href="#g-hill1" /></g>
        <g id="g-tuft"><path d="M-4 2L-5.5-3M0 2V-4M4 2L5.5-3M-6.5 2.5H6.5" stroke={palette.forest.tuft} strokeWidth="1" fill="none" strokeLinecap="round" /></g>
        <g id="g-wave"><path d="M-7 0q3.5-3 7 0t7 0" fill="none" stroke={palette.sea.wave} strokeWidth="1" strokeLinecap="round" /></g>
        <g id="g-sea"><use href="#g-wave" y="-3" /><use href="#g-wave" x="-3" y="4" /></g>
        <g id="g-land"><path d="M-10 4Q-7-2-3-2Q-1-8 3-5Q5-3 5-1Q10-1 10 4Q5 8-1 6Q-7 8-10 4Z" fill={palette.land.base} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M-12 9Q-7 7-3 9M3 9Q8 7 12 9" fill="none" stroke={palette.sea.wave} strokeWidth="1" strokeLinecap="round" /></g>
        <g id="g-lake"><ellipse rx="9" ry="5.5" fill={palette.sea.water} stroke={ink} strokeWidth="1" /></g>
        <g id="g-house"><rect x="-2.6" y="-2" width="5.2" height="4" fill={palette.house.wall} stroke={ink} strokeWidth=".6" /></g>
        <g id="g-keep"><path d="M-7 6V-4H-4V-7H-1.5V-4H1.5V-7H4V-4H7V6Z" fill={palette.accent.base} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" /><path d="M-1.8 6V2.2a1.8 1.8 0 0 1 3.6 0V6" fill={ink} /></g>
        <g id="g-castle"><path d="M-10 7V-3H-12V-8H-9V-6H-7V-8H-4V-3H4V-8H7V-6H9V-8H12V-3H10V7Z" fill={palette.paper.base} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" /><path d="M-2 7V2a2 2 0 0 1 4 0V7" fill={ink} /><path d="M0-3V-12L5-10.5L0-9" fill={palette.accent.base} stroke={ink} strokeWidth=".8" /></g>
        <g id="g-town"><circle r="6" fill={palette.paper.base} stroke={ink} strokeWidth="1.7" /><circle r="2.4" fill={palette.accent.base} /></g>
        <g id="g-village"><circle r="3.6" fill={palette.accent.base} stroke={ink} strokeWidth="1.1" /></g>
        {/* Markers of the settlements on the world map: a small ink ring over the drawn town, and an invisible circle as wide as the drawing, which names are set beside. */}
        {([["hamlet", 8, 2.1], ["village", 10, 2.3], ["town", 14, 2.7], ["city", 22, 3.1], ["port", 13, 2.5], ["castle", 12, 2.5]] as const).map(([kind, halo, r]) => (
          <g key={kind} id={`g-mark-${kind}`}>
            <circle r={halo} fill="none" />
            <circle r={r} fill={palette.paper.light} fillOpacity=".35" stroke={ink} strokeWidth=".75" strokeOpacity=".8" />
            <circle r=".85" fill={palette.accent.base} />
          </g>
        ))}
        <g id="g-crossroads"><circle r="7" fill={palette.paper.base} stroke={ink} strokeWidth="1" /><path d="M-5 0H5M0-5V5" fill="none" stroke={ink} strokeWidth="1.7" strokeLinecap="round" /></g>
        <g id="g-anchor"><circle r="9.5" fill={palette.paper.base} stroke={ink} strokeWidth="1" /><g fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round"><circle cy="-5.5" r="1.8" /><path d="M0-3.7V6M-3.5-1H3.5M-5.5 2Q-4.5 6.5 0 6.5Q4.5 6.5 5.5 2" /></g></g>
        <g id="g-inn"><path d="M-4 7V-7H5" stroke={ink} strokeWidth="1.4" fill="none" /><rect x="0" y="-5" width="6.5" height="5.5" fill={palette.accent.base} stroke={ink} strokeWidth=".8" /></g>
        <g id="g-temple"><path d="M-7-1L0-7L7-1Z" fill={palette.paper.base} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-5-1V6M-1.7-1V6M1.7-1V6M5-1V6M-7 6.5H7" stroke={ink} strokeWidth="1.1" /></g>
        <g id="g-realm"><path d="M-8 5V-4L-4 0L0-6L4 0L8-4V5Z" fill={palette.gold.base} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-8 5H8" stroke={ink} strokeWidth="1.6" /><circle cx="-8" cy="-4" r="1.2" fill={ink} /><circle cy="-6" r="1.2" fill={ink} /><circle cx="8" cy="-4" r="1.2" fill={ink} /></g>
        <g id="g-region"><path d="M-4 8V-8" stroke={ink} strokeWidth="1.3" strokeLinecap="round" /><path d="M-4-8L7-4.5L3-2.5L7 0L-4 0Z" fill={palette.banner.base} stroke={ink} strokeWidth=".8" strokeLinejoin="round" /></g>
        <g id="g-market"><path d="M-7 6.5V-1M7 6.5V-1M-9 6.5H9" stroke={ink} strokeWidth="1.2" /><path d="M-8.5-1L-6-7H6L8.5-1Z" fill={palette.accent.base} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M-4-1L-3-7M0-1V-7M4-1L3-7" stroke={parch} strokeWidth="1.3" /></g>
        <g id="g-harbour"><path d="M-9 6.5H9" stroke={ink} strokeWidth="1.3" /><path d="M-7 3H7Q5 6.5 0 6.5Q-5 6.5-7 3Z" fill={palette.house.wall} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M0 3V-8" stroke={ink} strokeWidth="1.1" /><path d="M1-7.5Q6-3 5 2H1Z" fill={parch} stroke={ink} strokeWidth=".9" strokeLinejoin="round" /></g>
        <g id="g-park"><circle r="9" fill={palette.turf.base} stroke={ink} strokeWidth="1" /><use href="#g-tree-b1" transform="translate(0 1)" /></g>
        <g id="g-gate"><path d="M-9 6.5V-5H-5V-3H5V-5H9V6.5H5V0A5 5 0 0 0-5 0V6.5Z" fill={parch} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" /><path d="M-5 6.5V0A5 5 0 0 1 5 0V6.5" fill={ink} fillOpacity=".75" /></g>
        <g id="g-building"><rect x="-5" y="-4" width="10" height="8" fill={palette.house.wall} stroke={ink} strokeWidth="1" /><path d="M-5.8-4L0-8.5L5.8-4Z" fill={palette.house.roof} stroke={ink} strokeWidth="1" strokeLinejoin="round" /></g>
        <g id="g-district"><use href="#g-house" x="-4" y="-3" /><use href="#g-house" x="3.5" y="-1" /><use href="#g-house" x="-1" y="4" /></g>
        <g id="g-poi"><ellipse cy="8" rx="4" ry="1.3" fill={ink} fillOpacity=".25" /><path d="M0 8C-1.5 3.5-6.5 0-6.5-4.5A6.5 6.5 0 0 1 6.5-4.5C6.5 0 1.5 3.5 0 8Z" fill={palette.accent.base} stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><circle cy="-4.5" r="2.4" fill={parch} stroke={ink} strokeWidth=".8" /></g>
        <g id="g-monument"><path d="M-1.9 3.5L-1.3-7.5L0-10L1.3-7.5L1.9 3.5Z" fill={parch} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M0.6-7L1 3" stroke={ink} strokeWidth=".6" /><rect x="-4.5" y="3.5" width="9" height="2.5" fill={palette.house.wall} stroke={ink} strokeWidth="1" /><path d="M-7 6.5H7" stroke={ink} strokeWidth="1.2" /></g>
        <g id="g-fountain"><path d="M-9 1.5H9Q8 6.5 0 6.5Q-8 6.5-9 1.5Z" fill={parch} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><ellipse cy="1.5" rx="9" ry="1.8" fill={palette.sea.water} stroke={ink} strokeWidth=".8" /><path d="M0 1.5V-4" stroke={ink} strokeWidth="1.3" /><ellipse cy="-4" rx="3" ry="1" fill={palette.sea.water} stroke={ink} strokeWidth=".7" /><path d="M0-5Q-3-10-6.5 0M0-5Q3-10 6.5 0M0-5V-8.5" fill="none" stroke={palette.sea.wave} strokeWidth=".9" strokeLinecap="round" /></g>
        <g id="g-statue"><path d="M-4.5 6.5V1H4.5V6.5Z" fill={palette.house.wall} stroke={ink} strokeWidth="1" strokeLinejoin="round" /><rect x="-5.5" y="-.5" width="11" height="1.5" fill={parch} stroke={ink} strokeWidth=".8" /><path d="M-2.3-.5L-1.6-6.5Q0-7.5 1.6-6.5L2.3-.5Z" fill={parch} stroke={ink} strokeWidth=".8" strokeLinejoin="round" /><path d="M1.3-6L4-10.5" stroke={ink} strokeWidth="1" strokeLinecap="round" /><circle cy="-9" r="1.7" fill={parch} stroke={ink} strokeWidth=".8" /><path d="M-6.5 6.5H6.5" stroke={ink} strokeWidth="1.2" /></g>
      </defs>
    </svg>
    </>
  );
}
