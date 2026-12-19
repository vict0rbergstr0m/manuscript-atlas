import { cartoucheSize, FRAME_INSET, type Box, type CityMap } from "../../lib/map-gen";

/** A city's name stands in a cartouche, the world map's own made smaller to suit a city sheet. */
export const CITY_TITLE_SCALE = 0.62;

/**
 * Where a city's cartouche stands: the corner of the sheet, the top ones first, with the least of the city under it (its wall, landmarks and names).
 */
export function cityCartouche(city: CityMap, lines: number): Box {
  const { w, h } = cartoucheSize(lines), width = w * CITY_TITLE_SCALE, height = h * CITY_TITLE_SCALE, edge = FRAME_INSET + 4;
  const boxes: Box[] = [[edge, edge], [city.width - edge - width, edge], [edge, city.height - edge - height], [city.width - edge - width, city.height - edge - height]].map(([x0, y0]) => ({ x0, y0, x1: x0 + width, y1: y0 + height }));
  const inside = (box: Box, x: number, y: number, pad: number) => x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad;
  const cost = (box: Box) => {
    let total = 0;
    for (const [x, y] of city.wall) if (inside(box, x, y, 8)) total += 3;
    for (const { x, y, r } of city.landmarks) if (inside(box, x, y, r)) total += 20;
    for (const { x, y } of city.labels) if (inside(box, x, y, 0)) total += 12;
    for (const { points } of city.fields) { const [x, y] = points[0]; if (inside(box, x, y, 0)) total += 0.2; }
    return total;
  };
  let best = boxes[0], low = Infinity;
  for (const box of boxes) { const c = cost(box); if (c < low - 1e-9) { low = c; best = box; } }
  return best;
}
