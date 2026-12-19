/**
 * Every colour the map sheet is drawn with, named by what it paints. The stylesheet reads them as `--map-*` custom properties (see `paletteVars`),
 * the glyph defs and the soft layers read them from here directly, because canvas cannot resolve `var()`. A group's `base` is the group's own name
 * (`paper.base` is `--map-paper`).
 */
export const palette = {
  paper: { base: "#efe6d2", ground: "#e8dbbd", light: "#fbf3dc" },
  ink: { base: "#3b2f23", umber: "#5a4532", bark: "#5a4a38" },
  /** The sea is `water` with glazes over it (the painted base): `shallow` teal near the coast, `deep` slate far out, a lake's `lakeRim` at its shore and `lakeHeart` lightening its middle. `ripple` is the ink of the ripple lines, the stipple in the shallows and the small waves. `shallowOuter` and `shallowInner` are the old halos along the coast, kept for a city sheet. */
  sea: { water: "#a9c4c4", lake: "#b4cdc5", shallow: "#79bdb0", deep: "#5b7d92", lakeRim: "#6f9d98", lakeHeart: "#e4f0e6", ripple: "#365f68", shallowOuter: "#7fa2a4", shallowInner: "#6f9597", wave: "#5c878c" },
  /** The pale rim of beach or rock just inside the inked coast. */
  coast: { rim: "#f7f0dc" },
  river: { base: "#4d7d89", bank: "#38595f" },
  /** Roads: the `base` brown of a road and a track, `light` the paler brown of a footpath. */
  road: { base: "#7a5634", light: "#a58763" },
  forest: {
    light: "#7c9a5a", dark: "#4f6d38", heart: "#4f6d38", tuft: "#55734f",
    // Each tree: a lit crown and the darker shade on its south-east, the side away from `LIGHT`.
    b1: { lit: "#8fae62", shade: "#6c8a45" }, b2: { lit: "#9bb86c", shade: "#738f4a" }, b3: { lit: "#86a25e", shade: "#657f40" },
    c1: { lit: "#74935a", shade: "#4f6c3a" }, c2: { lit: "#6c8c52", shade: "#4a6837" }, shrub: { lit: "#93b068", shade: "#6f8d49" },
    // The crowns of the woods in three shades (`edge` the lightest, `heart` the darkest), broadleaf and conifer, and the shrubs; `ground` is the pale green of the grass tufts of open land, `snag` the grey of a dead tree.
    crown: { edge: { lit: "#a3c070", shade: "#7b9a50" }, mid: { lit: "#8cab5f", shade: "#667f41" }, heart: { lit: "#71915a", shade: "#4d6838" } },
    fir: { edge: { lit: "#7ea068", shade: "#587b48" }, mid: { lit: "#678a55", shade: "#476a3a" }, heart: { lit: "#547549", shade: "#37562f" } },
    copse: { lit: "#9db96f", shade: "#79944f" }, grass: "#6d8a4c", snag: "#6b5a46",
  },
  /** Mountains and hills: `lit` the face towards the light, `shade` the warm grey-brown of the face away from it, `shadow` the ink of its hatching; a snowcap is `snow` in the light and `snowShade` out of it (blue-grey). */
  rock: { lit: "#e2d3b2", shadow: "#3b2f23", shade: "#a8916d", snow: "#fdfcf7", snowShade: "#aebccb" },
  /** `water` is the ink of a marsh's little pools and `reed` of its tufts. */
  marsh: { base: "#7f9c78", water: "#5a8590", reed: "#56734f" },
  /** The painted base (app/map/painted-base.ts): shade and light of the hills, a faint tint by height, and the watercolour washes of forest and marsh with the darker pigment that pools at their edge. */
  relief: { shadow: "#6a4a2c", light: "#fff3d2" },
  tint: { low: "#a9b77a", high: "#b98f55", peak: "#f4ecd6" },
  wash: { forest: "#7a9a52", forestEdge: "#42602f", forestHeart: "#3f5c2e", marsh: "#8aa08c", marshEdge: "#566e63" },
  /** The paper's own marks: the stains that blotch it and the darker edge of the sheet. */
  stain: { base: "#b79763", vignette: "#6b4a28" },
  /** The ploughed fields round a city, three patterns. */
  field: { a: { fill: "#e4d6b2", line: "#bfa877" }, b: { fill: "#dfd3a8", line: "#b49f6c" }, c: { fill: "#e6dcbc", line: "#c3b083" } },
  /** The farmland round a settlement: four tones of field, the furrows in them and the hedge between; `rough` is the grass of the bare ground between them, `tuft` the marks on it. */
  farm: { stubble: "#dccf93", crop: "#c3c78a", plough: "#d5ba88", young: "#acbb77", furrow: "#8b7b4b", hedge: "#6e8a4d", ground: "#f6edd2", rough: "#bccb88", tuft: "#76935a" },
  /** The buildings of the settlements: plaster walls with their shaded side, three kinds of roof (each with a lit and a shaded slope), stone, wood and the mound of a castle. */
  homes: {
    wall: { lit: "#e6d9b9", shade: "#c4ae86" }, door: "#5a4532",
    thatch: { lit: "#d3b872", shade: "#a98b4b" }, clay: { lit: "#c4785c", shade: "#964f3b" }, slate: { lit: "#8d98a2", shade: "#626d79" },
    weathered: { lit: "#b8a889", shade: "#86755d" },
    /** The hovels: grey-umber planks and wattle, turf, old hay, a plot's soil and its greens. */
    plank: { lit: "#a69985", shade: "#7e715f" }, turf: { lit: "#a5ab74", shade: "#7a8556" }, hay: { lit: "#dbc27c", shade: "#b29b57" }, soil: "#8b6c4b", leaf: "#7f9b58",
    stone: { lit: "#d3c9b0", shade: "#a0957e" }, wood: { lit: "#a98660", shade: "#7a5c3c" },
    mound: { lit: "#b3bd80", shade: "#7f9058" }, sail: "#f6eed6", hull: "#7a5a3c", flag: "#b3261e", water: "#8fb3b0",
  },
  roof: { dark: "#9a7455", light: "#c0a27c" },
  cobble: { base: "#e6dabb", dot: "#a89468", dotLight: "#bfae86" },
  turf: { base: "#b5c98c", blade: "#68854a" },
  house: { wall: "#cbb089", roof: "#a9876a" },
  land: { base: "#d9d4a3" },
  gold: { base: "#d8b25a" },
  banner: { base: "#6f8fa8" },
  wall: { base: "#e7d9bb", palisade: "#ebdfc4", stone: "#cdbb95", inner: "#d8c9a6" },
  town: {
    block: "#c9ad84", garden: "#93ab72", field: "#c2ad80", deck: "#d6c39b", street: "#e3d4b1", streetEdge: "#8a6a46", castle: "#e2d5b3",
    turfEdge: "#5f7a45", stall: "#c4574c", stallShade: "#9a3f38", stallAlt: "#ddd0ae", stallAltShade: "#b5a27a", causeway: "#d9c79f", path: "#e6d8b6", kerb: "#cddcd4",
  },
  /** The city sheet: the paved `street` between the houses, the lighter `main` of a main street and the `plaza` of a square, `yard` the garden behind a ring of houses, and the `wall` of a city, a band of stone lit on its north-west face. */
  city: {
    street: "#eadfc3", main: "#f3ead2", plaza: "#f2e9d0", kerb: "#8a6a46", yard: "#b7c48e", yardEdge: "#7f9363",
    /** The roofs seen from above, muted toward the paper: a dusty terracotta, a grey slate, straw, and weathered wood; the lit slope and the shaded one. */
    roof: { clay: { lit: "#cfa88f", shade: "#a47e6a" }, slate: { lit: "#aab0b3", shade: "#7b858c" }, thatch: { lit: "#d2bf8c", shade: "#a39262" }, weathered: { lit: "#bcb097", shade: "#8a7e69" }, wood: { lit: "#ab9774", shade: "#75633f" }, ruin: { lit: "#cfc5b0", shade: "#a99d85" } },
    /** Ruined ground: the grey-brown `ground` tint under a ruined district, the `floor` inside a shell of a house, the `debris` of its fallen stones. */
    ruin: { ground: "#7c6e5a", floor: "#8d806b", debris: "#4a3f33" },
    /** Rich gardens: the deep green of a hedged lawn, its hedge and the lit edge of the hedge. */
    lawn: { fill: "#6f9a52", hedge: "#3c5e2c", lit: "#9cc06a" },
    wall: { lit: "#e1d5b8", shade: "#9d8e72", top: "#efe5cc", inner: "#d8cdb0" },
  },
  border: { base: "#5b3f2a" },
  /** Lettering inks: the sea in the ripple's blue-grey, `realm` a dark red-brown, `region` sepia, and each kind of terrain in its own (forest sepia-green, mountains brown, lakes blue). */
  label: { base: "#2a2119", district: "#5b2b21", terrain: "#4b3d2e", sea: "#365f68", realm: "#5a2d22", region: "#6b4c2f", forest: "#44532f", mountains: "#5e4429", lake: "#2f5a70" },
  /** Selection, handles and warnings: the one red of the sheet, and what goes with it. */
  accent: { base: "#b3261e", hot: "#8a2118", halo: "#f6e8c4", handle: "#fbf3df", zone: "#2f7d4f" },
} as const;

/** The sheet's own palette, widened from the literal values so a variant can replace any of them. */
export type Palette = { [K in keyof typeof palette]: Tree<(typeof palette)[K]> };
type Tree<T> = T extends string ? string : { -readonly [K in keyof T]: Tree<T[K]> };

/**
 * The direction light comes FROM, as a unit vector in sheet space (y grows down): the upper left. Every shaded thing on the sheet (hillshade,
 * the shade side of a tree, hatching on a peak, a drop shadow) must agree with it, or the map reads as lit from two places at once.
 */
export const LIGHT: readonly [number, number] = [-Math.SQRT1_2, -Math.SQRT1_2];
/** The way a shadow falls: the other way from `LIGHT`, as a unit vector. A drop shadow of length `k` is the shape moved by `k * SHADOW`. */
export const SHADOW: readonly [number, number] = [-LIGHT[0], -LIGHT[1]];

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
/** The palette as CSS custom properties: `--map-` and the path of the colour, kebab-cased, with `base` left out. */
export function paletteVars(p: Palette = palette): Record<string, string> {
  const vars: Record<string, string> = {};
  const walk = (node: object, path: string[]) => {
    for (const [key, value] of Object.entries(node)) {
      const next = key === "base" ? path : [...path, kebab(key)];
      if (typeof value === "string") vars[`--map-${next.join("-")}`] = value;
      else walk(value, next);
    }
  };
  walk(p, []);
  return vars;
}
