/** The colours a district can be tinted: muted, to sit on parchment. `fill` washes the ground, `line` inks the border. */
export const tintColors = {
  ochre: { fill: "#b8782a", line: "#6e4710" },
  sage: { fill: "#7f9a62", line: "#46602f" },
  slate: { fill: "#5f7fa0", line: "#2f4b6b" },
  rose: { fill: "#c0707a", line: "#7e2f3b" },
  umber: { fill: "#8b6a4a", line: "#4f3620" },
  teal: { fill: "#3b9a74", line: "#175c40" },
  plum: { fill: "#8a5f8f", line: "#502d56" },
  olive: { fill: "#7d8a2e", line: "#4a5414" },
} as const;
export type Tint = keyof typeof tintColors;
export const tints = Object.keys(tintColors) as [Tint, ...Tint[]];
