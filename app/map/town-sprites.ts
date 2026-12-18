import { palette } from "../../lib/map-style";
import {
  HOUSE_VARIANTS, LANDMARKS, ROOF_NAMES, house, houseIcon, houseRoof, landmark, landmarkIcon,
  type Building, type LandmarkKind, type Piece, type Role,
} from "../../lib/map-style/houses";
import { registerSprite, type Context } from "./glyph-canvas";

/**
 * The houses, churches, castles, quays and boats of the settlements, drawn by code from the pieces of `lib/map-style/houses`: each a few flat shapes
 * in plaster, tile and stone, the sunlit side towards the north-west and the other in shade, with an ink line, and a faint cast shadow to the south-east.
 * Registered as `g-hut-v{n}` (a house, its roof from the set `n` falls in) and `g-{kind}-v{n}` for the landmarks.
 */

const { homes } = palette, ink = palette.ink.base;
/** The colour of a piece's role, with the roof the house was built with. */
function colour(role: Role, roof: number): string {
  const set = homes[ROOF_NAMES[roof]];
  switch (role) {
    case "wall": return homes.wall.lit;
    case "wallShade": return homes.wall.shade;
    case "roofLit": return set.lit;
    case "roofShade": return set.shade;
    case "stoneLit": return homes.stone.lit;
    case "stoneShade": return homes.stone.shade;
    case "door": return homes.door;
    case "wood": return homes.wood.lit;
    case "woodShade": return homes.wood.shade;
    case "sail": return homes.sail;
    case "hull": return homes.hull;
    case "flag": return homes.flag;
    case "moundLit": return homes.mound.lit;
    case "moundShade": return homes.mound.shade;
    case "water": return homes.water;
    case "ink": return ink;
  }
}

function paint(context: Context, piece: Piece, roof: number) {
  context.beginPath();
  piece.points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
  context.globalAlpha = piece.alpha ?? 1;
  if (piece.line) {
    context.strokeStyle = piece.role === "water" ? palette.sea.wave : ink; context.lineWidth = piece.line; context.lineCap = "round"; context.lineJoin = "round";
    context.stroke();
  } else {
    context.closePath();
    context.fillStyle = colour(piece.role, roof);
    context.fill();
  }
}

function drawBuilding(context: Context, { pieces, shadow }: Building, roof: number) {
  if (shadow) {
    context.fillStyle = palette.ink.umber; context.globalAlpha = 0.18;
    context.beginPath(); context.ellipse(shadow.x, shadow.y, shadow.rx, shadow.ry, 0.1, 0, Math.PI * 2); context.fill();
  }
  for (const piece of pieces) paint(context, piece, roof);
  context.globalAlpha = 1;
}

for (let n = 0; n < HOUSE_VARIANTS; n++) {
  const building = house(n), roof = houseRoof(n);
  registerSprite(houseIcon(n), (context) => drawBuilding(context, building, roof), building.reach);
}
for (const kind of Object.keys(LANDMARKS) as LandmarkKind[]) {
  for (let n = 0; n < LANDMARKS[kind]; n++) {
    const building = landmark(kind, n), roof = kind === "castle" || kind === "chapel" ? 1 : kind === "minster" || kind === "spire" ? 2 : 0;
    registerSprite(landmarkIcon(kind, n), (context) => drawBuilding(context, building, roof), building.reach);
  }
}
