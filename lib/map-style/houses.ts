import { hash2, rng } from "../map-gen/noise";
import type { Pt } from "../map-gen/geometry";

const seeded = (kind: number, n: number) => { const R = rng(Math.floor(hash2(n, kind, 9173) * 2e9) + 1); R(); R(); return R; };

/**
 * The geometry of the map's little buildings, as plain numbers: pitched-roof houses, churches and spires, a cathedral and a keep, castles on their
 * mounds, a quay and a boat. Nothing here draws; `app/map/town-sprites.ts` paints the pieces. As with the trees, x runs across, y grows down and the
 * foot of a building is on y = 0, so a glyph placed at a point stands on it and glyphs sorted by y overlap the right way round. Light comes from the
 * upper left (`LIGHT`): a gable has its west slope lit and its east slope in shade, a tower its east side.
 */

/** What a piece is painted as: a colour of the palette, which the roofs take from the set a house was built with. */
export type Role =
  | "wall" | "wallShade" | "roofLit" | "roofShade" | "stoneLit" | "stoneShade" | "door" | "wood" | "woodShade" | "sail" | "hull" | "flag"
  | "moundLit" | "moundShade" | "water" | "ink"
  | "plank" | "plankShade" | "thatchLit" | "thatchShade" | "turfLit" | "turfShade" | "hay" | "hayShade" | "soil" | "leaf";
/** A filled shape, or with `line` an open stroke of that width (in ink or its own colour). `alpha` fades it. */
export type Piece = { points: Pt[]; role: Role; line?: number; alpha?: number };
export type Shadow = { x: number; y: number; rx: number; ry: number };
export type Building = { pieces: Piece[]; shadow?: Shadow; reach: number; /** Half the width it takes up on the ground, and how deep. */ foot: [number, number] };

export const HOUSE_SHAPES = 6, ROOF_SETS = 3, HOUSE_VARIANTS = HOUSE_SHAPES * ROOF_SETS;
export const ROOF_NAMES = ["thatch", "clay", "slate"] as const;
/** The landmarks, how many of each there are, and the name each is registered under (`g-chapel-v0`). */
export const LANDMARKS = { chapel: 4, spire: 2, minster: 2, castle: 3, well: 1, pier: 1, boat: 2 } as const;
export type LandmarkKind = keyof typeof LANDMARKS;
export const houseIcon = (n: number) => `g-hut-v${n}`;
/** The hovels (low wooden huts of a hamlet or village, drawn at their own sprites `g-hovel-v{n}`) and the small props that stand by them (`g-prop-v{n}`). */
export const HOVELS = 8, PROPS = 4;
export const PROP_NAMES = ["woodpile", "fence", "haystack", "plot"] as const;
export const hovelIcon = (n: number) => `g-hovel-v${n}`;
export const propIcon = (n: number) => `g-prop-v${n}`;
/** The village chapels `chapel(n)` is drawn for: 0 and 1 are the stone church of a town, 2 a small wooden chapel and 3 a tiny stone one. */
export const VILLAGE_CHAPELS = [2, 3] as const;
export const landmarkIcon = (kind: LandmarkKind, n: number) => `g-${kind}-v${n}`;
/** The variant of a house or landmark icon, or null if it is not one of these. */
export function buildingOf(icon: string): { kind: "house" | "hovel" | "prop"; n: number } | { kind: LandmarkKind; n: number } | null {
  const house = /^g-hut-v(\d+)$/.exec(icon);
  if (house) return { kind: "house", n: Number(house[1]) };
  const own1 = /^g-(hovel|prop)-v(\d+)$/.exec(icon);
  if (own1) return { kind: own1[1] as "hovel" | "prop", n: Number(own1[2]) };
  const own = /^g-(chapel|spire|minster|castle|well|pier|boat)-v(\d+)$/.exec(icon);
  return own ? { kind: own[1] as LandmarkKind, n: Number(own[2]) } : null;
}

const r1 = (v: number) => Math.round(v * 100) / 100;
const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const tri = (a: Pt, b: Pt, c: Pt): Pt[] => [a, b, c];

/** A gable seen end-on: a wall with the east part in shade, a roof of two slopes (west lit, east in shade), an eave line and a door. */
function gable(x: number, w: number, wall: number, roof: number, chimney: number | null, door = true): Piece[] {
  const l = x - w / 2, r = x + w / 2, top = -wall, apex = top - roof, over = 0.55;
  const pieces: Piece[] = [
    { points: box(l, top, r, 0), role: "wall" },
    { points: box(x + w * 0.2, top, r, 0), role: "wallShade" },
  ];
  if (chimney !== null) pieces.push({ points: box(x + chimney - 0.45, apex + roof * 0.35 - 1.6, x + chimney + 0.45, apex + roof * 0.7), role: "stoneShade" });
  pieces.push(
    { points: tri([l - over, top], [x, apex], [x, top + 0.2]), role: "roofLit" },
    { points: tri([x, apex], [r + over, top], [x, top + 0.2]), role: "roofShade" },
    { points: [[l - over, top], [x, apex], [r + over, top]], role: "ink", line: 0.5, alpha: 0.75 },
    { points: [[l - over, top], [r + over, top]], role: "ink", line: 0.4, alpha: 0.55 },
    { points: [[l, 0], [r, 0]], role: "ink", line: 0.45, alpha: 0.6 },
  );
  if (door) pieces.push({ points: box(x - 0.4, -Math.min(1.5, wall * 0.62), x + 0.4, 0), role: "door" });
  return pieces;
}

/** A building whose ridge runs across the view: its one visible slope is in shade, with a lit ridge. */
function longhouse(x: number, w: number, wall: number, roof: number): Piece[] {
  const l = x - w / 2, r = x + w / 2, top = -wall, apex = top - roof, over = 0.6;
  return [
    { points: box(l, top, r, 0), role: "wall" },
    { points: box(x + w * 0.3, top, r, 0), role: "wallShade" },
    { points: [[l - over, top], [l + 0.9, apex], [r - 0.9, apex], [r + over, top]], role: "roofShade" },
    { points: [[l + 0.9, apex], [r - 0.9, apex], [r - 0.9 - 0.4, apex + 0.9], [l + 0.9 + 0.4, apex + 0.9]], role: "roofLit" },
    { points: [[l - over, top], [l + 0.9, apex], [r - 0.9, apex], [r + over, top], [l - over, top]], role: "ink", line: 0.5, alpha: 0.75 },
    { points: [[l, 0], [r, 0]], role: "ink", line: 0.45, alpha: 0.6 },
    { points: box(x - w * 0.18 - 0.4, -1.3, x - w * 0.18 + 0.4, 0), role: "door" },
  ];
}

/** A square tower (east side in shade) with a battlement or a pointed cap; `cap` is the cap's height, 0 for battlements. */
function tower(x: number, w: number, h: number, cap: number, capRole: "roof" | "stone" = "stone", base = 0): Piece[] {
  const l = x - w / 2, r = x + w / 2, top = base - h, pieces: Piece[] = [
    { points: box(l, top, r, base), role: "stoneLit" },
    { points: box(x + w * 0.15, top, r, base), role: "stoneShade" },
    { points: [[l, base], [l, top], [r, top], [r, base]], role: "ink", line: 0.5, alpha: 0.7 },
  ];
  // Courses of stone, and arrow slits, so a tower is not a blank block.
  for (let y = top + 2.4; y < base - 1; y += 2.4) pieces.push({ points: [[l, y], [r, y]], role: "ink", line: 0.25, alpha: 0.2 });
  if (w >= 3 && h >= 6) for (let y = top + 2; y < base - 3; y += 4.2) pieces.push({ points: box(x - 0.25, y, x + 0.25, y + 1.4), role: "door" });
  if (cap > 0) {
    const lit: Role = capRole === "roof" ? "roofLit" : "stoneLit", shade: Role = capRole === "roof" ? "roofShade" : "stoneShade";
    pieces.push(
      { points: tri([l - 0.25, top], [x, top - cap], [x, top + 0.1]), role: lit },
      { points: tri([x, top - cap], [r + 0.25, top], [x, top + 0.1]), role: shade },
      { points: [[l - 0.25, top], [x, top - cap], [r + 0.25, top]], role: "ink", line: 0.45, alpha: 0.8 },
    );
  } else {
    const n = Math.max(2, Math.round(w / 1.5)), gap = w / (2 * n - 1);
    for (let i = 0; i < n; i++) pieces.push({ points: box(l + i * 2 * gap, top - 0.9, l + i * 2 * gap + gap, top), role: i * 2 * gap + l > x ? "stoneShade" : "stoneLit" });
    pieces.push({ points: [[l, top - 0.9], [l, top], [r, top]], role: "ink", line: 0.4, alpha: 0.6 });
  }
  return pieces;
}

const arch = (x: number, h: number, w: number): Piece => ({ points: [[x - w / 2, 0], [x - w / 2, -h + w / 2], [x - w / 4, -h + w * 0.15], [x, -h], [x + w / 4, -h + w * 0.15], [x + w / 2, -h + w / 2], [x + w / 2, 0]], role: "door" });

const cast = (w: number, depth = 1): Shadow => ({ x: w * 0.3, y: 0.4, rx: w * 0.7, ry: depth });
const reachOf = (pieces: Piece[], shadow?: Shadow) => {
  let reach = 0;
  for (const { points } of pieces) for (const [x, y] of points) reach = Math.max(reach, Math.abs(x), Math.abs(y));
  if (shadow) reach = Math.max(reach, shadow.x + shadow.rx, shadow.y + shadow.ry);
  return Math.ceil(reach) + 2;
};
const make = (pieces: Piece[], foot: [number, number], shadow?: Shadow): Building => ({ pieces, shadow, foot, reach: reachOf(pieces, shadow) });

/** The shapes of a house: `[width, wall, roof, kind]`. */
const SHAPES: [number, number, number, "gable" | "long" | "chimney"][] = [
  [3.4, 1.8, 2.2, "gable"], [4.2, 2.2, 2.7, "gable"], [5.4, 2.1, 2.5, "long"], [3.6, 3.0, 3.1, "chimney"], [6.4, 2, 2.2, "long"], [4.8, 2.6, 2.9, "chimney"],
];
export const houseRoof = (n: number) => Math.floor(n / HOUSE_SHAPES) % ROOF_SETS;
/** House `n`: shape `n % 6`, with the roof set `floor(n / 6)`. */
export function house(n: number): Building {
  const [w, wall, roof, kind] = SHAPES[((n % HOUSE_SHAPES) + HOUSE_SHAPES) % HOUSE_SHAPES], R = seeded(7, n);
  const pieces = kind === "long" ? longhouse(0, w, wall, roof) : gable(0, w, wall, roof, kind === "chimney" ? (R() < 0.5 ? -w * 0.18 : w * 0.28) : null);
  return make(pieces, [w / 2 + 0.6, 1.2], cast(w, 0.9));
}
/** How wide the house with this variant stands, for spacing. */
export const houseWidth = (n: number) => SHAPES[((n % HOUSE_SHAPES) + HOUSE_SHAPES) % HOUSE_SHAPES][0] + 1;

/** A village church: a nave with a roof and a square tower with a steeple, on the left (variant 0) or the right. */
function chapel(n: number): Building {
  if (n >= 2) return n === 2 ? woodChapel() : stoneChapel();
  const side = n % 2 ? 1 : -1, pieces = [
    ...gable(-side * 1.1, 4.4, 2.5, 2.5, null, false),
    ...tower(side * 2.3, 2.1, 6.2, 2.9, "roof"),
    arch(-side * 1.1, 1.6, 1.0),
  ];
  return make(pieces, [4.3, 1.3], cast(7, 1));
}

/** A town's minster: a long nave with a high tower and a spire (variant 1: a second, shorter tower). */
function spire(n: number): Building {
  const pieces = [
    ...longhouse(1.2, 7.4, 3.3, 3.2),
    ...tower(-3.3, 2.8, 8.6, 5.8, "stone"),
    ...(n % 2 ? tower(5.1, 2.1, 5.2, 2.6, "stone") : []),
    arch(-3.3, 2.4, 1.2), arch(1.2, 2, 1.1),
  ];
  return make(pieces, [6.8, 1.6], cast(11, 1.2));
}

/** A city's great church (variant 0: twin towers with spires over a high nave) or its keep (variant 1: a square tower with battlements, a turret and a flag). */
function minster(n: number): Building {
  if (n % 2 === 0) {
    const pieces = [
      ...longhouse(0, 11.5, 4.4, 3.8),
      ...tower(-4.6, 3.1, 10.8, 5.4, "stone"), ...tower(4.6, 3.1, 10.8, 5.4, "stone"),
      ...tower(0.4, 1.6, 8.4, 3.6, "stone", -4.4 + 3.8 * 0.6),
      arch(0, 3.3, 1.8), arch(-4.6, 2.6, 1.2), arch(4.6, 2.6, 1.2),
    ];
    return make(pieces, [8, 1.8], cast(15, 1.4));
  }
  const pieces = [
    ...tower(0, 8, 11.5, 0),
    ...tower(-4.4, 2.8, 15, 4, "roof"),
    arch(0.2, 3.6, 2),
    { points: [[2.6, -12.4], [2.6, -18.5]] as Pt[], role: "ink" as Role, line: 0.6 },
    { points: [[2.6, -18.5], [6.4, -17.2], [2.6, -15.8]] as Pt[], role: "flag" as Role },
  ];
  return make(pieces, [6.8, 1.8], cast(13, 1.4));
}

/** A castle on its mound: a curtain wall with round towers and a keep (variant 0), a gatehouse between two towers (1), a lone keep on a motte (2). */
function castle(n: number): Building {
  const mound: Piece[] = [
    { points: ellipse(0, -0.6, 14, 4.2), role: "moundShade" },
    { points: ellipse(-0.9, -1.1, 12.6, 3.5), role: "moundLit" },
    { points: ellipse(0, -0.6, 14, 4.2).concat([[14, -0.6]]), role: "ink", line: 0.45, alpha: 0.5 },
  ];
  const wall = (l: number, r: number, h: number): Piece[] => [
    { points: box(l, -h - 3.2, r, -3.2), role: "stoneLit" }, { points: box(l + (r - l) * 0.55, -h - 3.2, r, -3.2), role: "stoneShade" },
    { points: [[l, -3.2], [l, -h - 3.2], [r, -h - 3.2], [r, -3.2]], role: "ink", line: 0.5, alpha: 0.7 },
  ];
  let pieces: Piece[];
  if (n % 3 === 0) {
    pieces = [...mound, ...wall(-10, 10, 4.2), ...tower(-10, 3.4, 8.6, 3.2, "roof", -3.2), ...tower(10, 3.4, 8.6, 3.2, "roof", -3.2), ...tower(1, 6.4, 11, 0, "stone", -4.6), arch(1, 3, 1.8)];
    pieces.push({ points: [[3.4, -17.3], [3.4, -23]] as Pt[], role: "ink", line: 0.6 }, { points: [[3.4, -23], [7.2, -21.7], [3.4, -20.4]] as Pt[], role: "flag" });
  } else if (n % 3 === 1) {
    pieces = [...mound, ...wall(-11, 11, 4), ...tower(-7, 4, 11, 3.8, "roof", -3.2), ...tower(7, 4, 11, 3.8, "roof", -3.2), ...wall(-3, 3, 5.4), arch(0, 4.6, 2.4)];
    pieces.push({ points: [[-3.5, -12.2], [3.5, -12.2]] as Pt[], role: "ink", line: 0.5, alpha: 0.7 }, { points: [[0, -9.8], [0, -16]] as Pt[], role: "ink", line: 0.6 }, { points: [[0, -16], [3.6, -14.8], [0, -13.6]] as Pt[], role: "flag" });
  } else {
    pieces = [...mound, ...tower(0, 6.6, 12, 0, "stone", -3.4), ...tower(-4.6, 2.6, 7.4, 2.8, "roof", -3.2), arch(0, 3.2, 1.8)];
    pieces.push({ points: [[-11, -1.2], [-8, -3.6], [-5, -1.2], [-2, -3.6], [1, -1.2]] as Pt[], role: "ink", line: 0.4, alpha: 0.5 });
    pieces.push({ points: [[2.4, -15.4], [2.4, -21]] as Pt[], role: "ink", line: 0.6 }, { points: [[2.4, -21], [6, -19.8], [2.4, -18.6]] as Pt[], role: "flag" });
  }
  return make(pieces, [12, 3], cast(24, 1.6));
}

function ellipse(cx: number, cy: number, rx: number, ry: number, steps = 18): Pt[] {
  return Array.from({ length: steps }, (_, i): Pt => [r1(cx + Math.cos((i / steps) * Math.PI * 2) * rx), r1(cy + Math.sin((i / steps) * Math.PI * 2) * ry)]);
}

/** A well: a low ring of stone with a little roof on two posts. */
function well(): Building {
  const pieces: Piece[] = [
    { points: ellipse(0, -0.8, 1.7, 0.9), role: "stoneShade" },
    { points: ellipse(-0.1, -1.1, 1.4, 0.65), role: "water" },
    { points: [[-1.5, -0.6], [-1.5, -3], [1.5, -3], [1.5, -0.6]] as Pt[], role: "ink", line: 0.4, alpha: 0.8 },
    { points: tri([-2, -3], [0, -4.6], [2, -3]), role: "roofLit" },
    { points: tri([0, -4.6], [2, -3], [0, -3]), role: "roofShade" },
  ];
  return make(pieces, [2, 1.2], cast(3, 0.6));
}

/** A wooden quay running out from the shore along +x, on posts. */
function pier(): Building {
  const pieces: Piece[] = [
    { points: box(0, -0.9, 11, 0.9), role: "wood" },
    { points: box(0, 0.3, 11, 0.9), role: "woodShade" },
    { points: [[0, -0.9], [11, -0.9]] as Pt[], role: "ink", line: 0.4, alpha: 0.6 },
    ...[1.5, 5, 9.5].map((x): Piece => ({ points: box(x - 0.35, 0.9, x + 0.35, 2.4), role: "ink", alpha: 0.7 })),
    ...[2.8, 4.2, 6.9, 8.2].map((x): Piece => ({ points: [[x, -0.9], [x, 0.9]] as Pt[], role: "ink", line: 0.25, alpha: 0.4 })),
  ];
  return make(pieces, [6, 2]);
}

/** A little boat on the water, with a sail (variant 1: furled, a rowing boat). */
function boat(n: number): Building {
  const hull: Pt[] = [[-3.6, -1.6], [-2.4, 0.2], [2.4, 0.2], [3.8, -1.8], [1.8, -1], [-1.6, -1]];
  const pieces: Piece[] = [
    { points: [[-4, 1.4], [-2, 0.9], [-0.5, 1.4], [1.5, 0.9], [3.5, 1.4]] as Pt[], role: "water", line: 0.45, alpha: 0.7 },
    { points: hull, role: "hull" },
    { points: hull.concat([hull[0]]), role: "ink", line: 0.45, alpha: 0.8 },
  ];
  if (n % 2 === 0) pieces.push({ points: [[0, -1], [0, -8.5]] as Pt[], role: "ink", line: 0.5 }, { points: tri([0.5, -8], [3.4, -1.7], [0.5, -1.7]), role: "sail" }, { points: [[0.5, -8], [3.4, -1.7], [0.5, -1.7]] as Pt[], role: "ink", line: 0.35, alpha: 0.7 });
  else pieces.push({ points: [[-1, -1], [-3, -3.6]] as Pt[], role: "ink", line: 0.4 }, { points: [[1, -1], [3, -3.4]] as Pt[], role: "ink", line: 0.4 });
  return make(pieces, [4, 1.2]);
}

/** The building a landmark's variant is. */
export function landmark(kind: LandmarkKind, n: number): Building {
  switch (kind) {
    case "chapel": return chapel(n);
    case "spire": return spire(n);
    case "minster": return minster(n);
    case "castle": return castle(n);
    case "well": return well();
    case "pier": return pier();
    case "boat": return boat(n);
  }
}

// ---- Hovels: low, small, irregular wooden huts for hamlets and villages (and the edges of towns), 0.6 to 0.8 the size of a house. ----

/** An eave line that is not straight: the points from `x0` to `x1` along height `y`, each lifted or dropped a little by `R`. */
function ragged(x0: number, x1: number, y: number, R: () => number, amount = 0.28): Pt[] {
  const n = Math.max(2, Math.round(Math.abs(x1 - x0) / 0.9)), out: Pt[] = [];
  for (let i = 0; i <= n; i++) out.push([r1(x0 + ((x1 - x0) * i) / n), r1(y + (i % 2 ? 1 : -0.3) * amount * (0.4 + R()))]);
  return out;
}
/** Walls of planks or wattle: a plank face with its east part in shade, and upright plank lines. */
function planks(l: number, r: number, top: number, door = true, doorAt = 0): Piece[] {
  const pieces: Piece[] = [{ points: box(l, top, r, 0), role: "plank" }, { points: box(l + (r - l) * 0.62, top, r, 0), role: "plankShade" }];
  for (let x = l + 0.8; x < r - 0.3; x += 0.8) pieces.push({ points: [[x, top], [x, 0]], role: "ink", line: 0.2, alpha: 0.22 });
  pieces.push({ points: [[l, 0], [r, 0]], role: "ink", line: 0.4, alpha: 0.6 });
  if (door) pieces.push({ points: box(doorAt - 0.35, -Math.min(1.1, -top * 0.75), doorAt + 0.35, 0), role: "door" });
  return pieces;
}
type Cover = "thatch" | "turf";
const lit = (c: Cover): Role => (c === "thatch" ? "thatchLit" : "turfLit"), shade = (c: Cover): Role => (c === "thatch" ? "thatchShade" : "turfShade");
/** A steep pitched roof seen end-on with a ragged eave (west slope lit, east in shade). */
function steep(x: number, w: number, top: number, roof: number, cover: Cover, R: () => number, tilt = 0): Piece[] {
  const l = x - w / 2 - 0.45, r = x + w / 2 + 0.45, apex: Pt = [x + tilt, top - roof], west = ragged(l, x, top, R), east = ragged(x, r, top, R);
  return [
    { points: [...west, apex], role: lit(cover) }, { points: [apex, ...east], role: shade(cover) },
    { points: [west[0], apex, east[east.length - 1]], role: "ink", line: 0.45, alpha: 0.75 },
  ];
}
/** A hipped roof: the long front slope in shade with the lit hip at its west end. */
function hipped(x: number, w: number, top: number, roof: number, cover: Cover, R: () => number): Piece[] {
  const l = x - w / 2 - 0.5, r = x + w / 2 + 0.5, a = w * 0.2, eave = ragged(l, r, top, R);
  return [
    { points: [...eave, [x + a, top - roof], [x - a, top - roof]], role: shade(cover) },
    { points: [eave[0], [x - a, top - roof], [l + w * 0.34, top + 0.1]], role: lit(cover) },
    { points: [eave[0], [x - a, top - roof], [x + a, top - roof], eave[eave.length - 1]], role: "ink", line: 0.45, alpha: 0.75 },
  ];
}
/** A low sod roof, humped like a loaf, grown over with tufts. */
function sod(x: number, w: number, top: number, hump: number, R: () => number): Piece[] {
  const l = x - w / 2 - 0.5, r = x + w / 2 + 0.5, arc: Pt[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; arc.push([r1(l + (r - l) * t), r1(top - Math.sin(t * Math.PI) * hump)]); }
  const pieces: Piece[] = [
    { points: [...arc, [r, top + 0.2], [l, top + 0.2]], role: "turfShade" },
    { points: [...arc.slice(0, 5), [x, top + 0.1], [l, top + 0.1]], role: "turfLit" },
    { points: arc, role: "ink", line: 0.45, alpha: 0.7 },
  ];
  for (let i = 0; i < 3; i++) { const t = 0.2 + 0.6 * R(), px = l + (r - l) * t, py = top - Math.sin(t * Math.PI) * hump; pieces.push({ points: [[px, py], [px + 0.2, py - 0.55]], role: "leaf", line: 0.3 }); }
  return pieces;
}
/** A smoke-hole: a crooked little stack of sticks and daub through the roof, with a wisp. */
const smoke = (x: number, y: number, lean: number): Piece[] => [
  { points: [[x - 0.4, y + 0.5], [x - 0.3 + lean, y - 1], [x + 0.4 + lean, y - 1], [x + 0.5, y + 0.5]], role: "stoneShade" },
  { points: [[x - 0.4, y + 0.5], [x - 0.3 + lean, y - 1], [x + 0.4 + lean, y - 1], [x + 0.5, y + 0.5]], role: "ink", line: 0.3, alpha: 0.6 },
  { points: [[x + lean, y - 1.3], [x + lean + 0.5, y - 2.1], [x + lean - 0.2, y - 2.9]], role: "ink", line: 0.25, alpha: 0.22 },
];
/** A shed roof against a side wall (`side` -1 west, 1 east), falling to the ground. */
function leanTo(x: number, side: -1 | 1, height: number, reach: number): Piece[] {
  const far = x + side * reach, top = -height;
  return [
    { points: box(Math.min(x, far), top, Math.max(x, far), 0), role: "plankShade" },
    { points: [[x, top - 0.5], [far, top + 0.6], [far + side * 0.5, top + 1.1], [x, top + 0.2]], role: side < 0 ? "thatchLit" : "thatchShade" },
    { points: [[x, top - 0.5], [far, top + 0.6], [far + side * 0.5, top + 1.1]], role: "ink", line: 0.4, alpha: 0.7 },
  ];
}
/** The shapes of a hovel: `[width, wall, roof]`. */
const HOVEL_SHAPES: [number, number, number][] = [[2.6, 1.2, 2.0], [3.4, 1.3, 1.6], [3.8, 1.0, 1.1], [3.0, 1.0, 2.2], [2.8, 1.3, 1.9], [3.2, 1.2, 1.5], [3.6, 1.1, 1.5], [2.4, 0.5, 2.6]];
/** Half the width plus a little, to space hovels by. */
export const hovelWidth = (n: number) => HOVEL_SHAPES[((n % HOVELS) + HOVELS) % HOVELS][0] + 0.6;
/** Hovel `n` (0 to 7): steep thatch, hipped, a turf loaf, a round hut, with lean-tos and smoke-holes in the mix. Deterministic. */
export function hovel(n: number): Building {
  const k = ((n % HOVELS) + HOVELS) % HOVELS, [w, wall, roof] = HOVEL_SHAPES[k], R = seeded(11, k), top = -wall;
  let pieces: Piece[];
  switch (k) {
    case 0: pieces = [...planks(-w / 2, w / 2, top, true, -0.4), ...steep(0, w, top, roof, "thatch", R, 0.15), ...smoke(0.5, top - roof * 0.75, 0.5)]; break;
    case 1: pieces = [...planks(-w / 2, w / 2, top, true, 0.3), ...hipped(0, w, top, roof, "thatch", R), ...smoke(-0.6, top - roof * 0.9, -0.3)]; break;
    case 2: pieces = [...planks(-w / 2, w / 2, top, true, 0), ...sod(0, w, top, roof, R)]; break;
    case 3: {
      const rx = w / 2, apex: Pt = [0, top - roof], rim = ragged(-rx - 0.5, rx + 0.5, top, R);
      pieces = [
        { points: [[-rx, top + 0.2], ...Array.from({ length: 9 }, (_, i): Pt => [r1(-rx + (2 * rx * i) / 8), r1(0.3 + Math.sin((i / 8) * Math.PI) * 0.35)]), [rx, top + 0.2]], role: "plank" },
        { points: box(rx * 0.25, top, rx, 0.3), role: "plankShade" },
        { points: [rim[0], apex, ...rim.slice(1, 3).map((p): Pt => [p[0], p[1]]), [0.1, top + 0.1]], role: "thatchLit" },
        { points: [apex, ...rim.slice(Math.floor(rim.length / 2))], role: "thatchShade" },
        { points: [rim[0], apex, rim[rim.length - 1]], role: "ink", line: 0.45, alpha: 0.75 },
        { points: box(-0.35, -0.9, 0.35, 0.3), role: "door" },
        ...smoke(0.2, top - roof * 0.92, 0.3),
      ]; break;
    }
    case 4: pieces = [...leanTo(w / 2, 1, wall * 0.9, 1.5), ...planks(-w / 2, w / 2, top, true, -0.5), ...steep(0, w, top, roof, "thatch", R, -0.1)]; break;
    case 5: pieces = [...planks(-w / 2, w / 2, top, true, 0.5), ...steep(0, w, top, roof, "turf", R), ...smoke(-0.7, top - roof * 0.65, -0.5)]; break;
    case 6: pieces = [...leanTo(-w / 2, -1, wall * 0.85, 1.3), ...planks(-w / 2, w / 2, top, true, 0.2), ...hipped(0, w, top, roof, "turf", R), ...smoke(0.9, top - roof * 0.9, 0.4)]; break;
    default: pieces = [...planks(-w / 2 + 0.3, w / 2 - 0.3, top, true, 0), ...steep(0, w, top, roof, "thatch", R, 0.2)]; break;
  }
  const fw = w / 2 + (k === 4 ? 1.5 : k === 6 ? 1.3 : 0.5);
  return make(pieces, [fw, 1], cast(w, 0.7));
}

/** A small prop that stands by a hovel: a woodpile, a fence stub, a haystack or a plot of vegetables. */
export function prop(n: number): Building {
  const k = ((n % PROPS) + PROPS) % PROPS, R = seeded(13, k);
  let pieces: Piece[];
  if (k === 0) {
    pieces = [{ points: box(-1.6, -1.5, 1.6, 0), role: "woodShade" }, { points: box(-1.6, -1.5, 0.4, 0), role: "wood" }, ...[-1.1, -0.3, 0.5, 1.2].map((x): Piece => ({ points: [[x, -1.5], [x, 0]], role: "ink", line: 0.25, alpha: 0.4 })), { points: [[-1.6, -0.75], [1.6, -0.75]], role: "ink", line: 0.25, alpha: 0.4 }, { points: [[-1.6, -1.5], [1.6, -1.5], [1.6, 0], [-1.6, 0], [-1.6, -1.5]], role: "ink", line: 0.4, alpha: 0.65 }];
  } else if (k === 1) {
    pieces = [];
    for (const x of [-2.2, -0.7, 0.9, 2.4]) pieces.push({ points: box(x - 0.2, -1.5 - R() * 0.4, x + 0.2, 0), role: "wood" });
    pieces.push({ points: [[-2.2, -1.1], [2.4, -0.9]], role: "ink", line: 0.35, alpha: 0.7 }, { points: [[-2.2, -0.5], [2.4, -0.4]], role: "ink", line: 0.35, alpha: 0.7 });
  } else if (k === 2) {
    pieces = [
      { points: [[-1.8, 0], [-1.5, -1.6], [-0.5, -2.7], [0, -3.1], [0.5, -2.7], [1.5, -1.6], [1.8, 0]], role: "hayShade" },
      { points: [[-1.8, 0], [-1.5, -1.6], [-0.5, -2.7], [0, -3.1], [-0.2, -1.4], [-0.5, 0]], role: "hay" },
      { points: [[-1.8, 0], [-1.5, -1.6], [-0.5, -2.7], [0, -3.1], [0.5, -2.7], [1.5, -1.6], [1.8, 0]], role: "ink", line: 0.4, alpha: 0.65 },
      { points: [[-0.9, -0.9], [-0.1, -2], [0.8, -1.1]], role: "ink", line: 0.2, alpha: 0.3 },
    ];
  } else {
    pieces = [{ points: [[-2.4, -0.2], [2.4, -0.2], [2.8, 1.7], [-2.8, 1.7]], role: "soil" }];
    for (let i = 0; i < 3; i++) {
      const y = 0.2 + i * 0.5;
      for (let x = -2; x <= 2; x += 0.8) pieces.push({ points: [[x - 0.3, y + 0.1], [x, y - 0.5], [x + 0.3, y + 0.1]], role: "leaf" });
    }
    pieces.push({ points: [[-2.4, -0.2], [2.4, -0.2], [2.8, 1.7], [-2.8, 1.7], [-2.4, -0.2]], role: "ink", line: 0.35, alpha: 0.6 });
  }
  return make(pieces, [3, 1.2], k === 3 ? undefined : cast(3, 0.5));
}

/** A small wooden chapel: a plank nave with a steep shingled roof and a bellcote on the ridge. */
function woodChapel(): Building {
  const R = seeded(17, 2), top = -2.2;
  return make([
    ...planks(-2.5, 2.5, top, false), { points: box(-0.45, -1.5, 0.45, 0), role: "door" },
    ...steep(0, 5, top, 3.0, "thatch", R),
    { points: box(-0.6, top - 4.2, 0.6, top - 2.4), role: "plank" }, { points: box(0.1, top - 4.2, 0.6, top - 2.4), role: "plankShade" },
    { points: [[-0.9, top - 4.2], [0, top - 5.8], [0.9, top - 4.2]], role: "thatchShade" }, { points: [[-0.9, top - 4.2], [0, top - 5.8], [0.9, top - 4.2]], role: "ink", line: 0.4, alpha: 0.7 },
    { points: box(-0.2, top - 3.7, 0.2, top - 2.9), role: "door" },
  ], [3.2, 1.1], cast(5.4, 0.8));
}
/** A tiny stone chapel: rubble walls, a clay roof and a little bellcote. */
function stoneChapel(): Building {
  const l = -2.1, r = 2.1, top = -2.6, apex = top - 2.3, over = 0.5;
  return make([
    { points: box(l, top, r, 0), role: "stoneLit" }, { points: box(0.8, top, r, 0), role: "stoneShade" },
    ...[-1.6, -0.6, 0.4, 1.4].map((x): Piece => ({ points: [[x, top], [x + 0.3, 0]], role: "ink", line: 0.2, alpha: 0.2 })),
    { points: [[l - over, top], [0, apex], [0, top + 0.2]], role: "roofLit" }, { points: [[0, apex], [r + over, top], [0, top + 0.2]], role: "roofShade" },
    { points: [[l - over, top], [0, apex], [r + over, top]], role: "ink", line: 0.5, alpha: 0.75 },
    { points: [[l, 0], [r, 0]], role: "ink", line: 0.45, alpha: 0.6 },
    arch(0, 1.5, 0.9),
    { points: box(-0.45, -6.4, 0.45, -4.9), role: "stoneLit" }, { points: box(0.1, -6.4, 0.45, -4.9), role: "stoneShade" },
    { points: [[-0.7, -6.4], [0, -7.6], [0.7, -6.4]], role: "roofShade" },
    { points: box(-0.15, -6, 0.15, -5.3), role: "door" },
  ], [2.9, 1.1], cast(4.6, 0.8));
}
