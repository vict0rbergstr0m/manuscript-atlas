import { palette } from "../../lib/map-style";

/**
 * A postcard: the view the reader has, saved as a PNG. The painted base, the ink, the labels, the frame and cartouche are SVG sheets of the page and
 * the glyphs, life and fog are canvases; they are put together in the order the page stacks them. An SVG drawn as a picture has none of the page's
 * stylesheet, fonts or defs, so each sheet is copied with the styles it has computed written onto its elements, the glyph defs added, the pictures it
 * holds (blob URLs) turned into data URLs and the lettering's font files embedded as data URLs.
 */

/** The styles the sheets' rules set, copied to each element as they compute. */
const STYLES = ["fill", "fill-opacity", "stroke", "stroke-opacity", "stroke-width", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
  "opacity", "display", "visibility", "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor", "paint-order", "filter", "mix-blend-mode",
  "rotate", "transform-box", "transform-origin", "dominant-baseline"];
/** The longest side of a postcard, px. */
export const MAX_SIDE = 4096;

const dataUrl = (blob: Blob) => new Promise<string>((done, fail) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.onerror = () => fail(reader.error); reader.readAsDataURL(blob); });
const fetched = new Map<string, Promise<string>>();
/** A file as a data URL, fetched once. */
function inline(url: string) {
  let found = fetched.get(url);
  if (!found) { found = fetch(url).then((reply) => { if (!reply.ok) throw new Error(`${url}: ${reply.status}`); return reply.blob(); }).then(dataUrl); fetched.set(url, found); }
  return found;
}

/** The sheet's elements with their styles as they compute now, written on the copy; whatever is an editing aid (`data-overlay`) is left out. */
function copyStyles(live: Element, copy: Element, families: Set<string>) {
  if (live.hasAttribute("data-overlay")) { copy.remove(); return; }
  if (live instanceof SVGElement && copy instanceof SVGElement && live.tagName !== "defs") {
    const computed = getComputedStyle(live);
    for (const name of STYLES) { const value = computed.getPropertyValue(name); if (value) copy.style.setProperty(name, value); }
    if (live.tagName === "text" || live.tagName === "tspan") families.add(computed.fontFamily);
  }
  for (let i = live.children.length - 1; i >= 0; i--) if (copy.children[i]) copyStyles(live.children[i], copy.children[i], families);
}

/** The `@font-face` rules of the families the sheets use, with their files embedded. */
async function fontFaces(families: Set<string>) {
  const used = [...families].join(",").toLowerCase(), rules: CSSFontFaceRule[] = [];
  for (const sheet of document.styleSheets) {
    let list: CSSRuleList;
    try { list = sheet.cssRules; } catch { continue; }
    for (const rule of list) if (rule instanceof CSSFontFaceRule && used.includes(rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim().toLowerCase())) rules.push(rule);
  }
  // A font file that cannot be had leaves its face out: the lettering falls back, but the postcard is still made.
  const faces = await Promise.all(rules.map(async (rule) => { try {
    const src = rule.style.getPropertyValue("src");
    const embedded = await Promise.all([...src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)(\s*format\([^)]*\))?/g)].map(async ([, url, format]) => `url(${await inline(new URL(url, rule.parentStyleSheet?.href ?? document.baseURI).href)})${format ?? ""}`));
    const { style } = rule;
    return `@font-face{font-family:${style.getPropertyValue("font-family")};font-style:${style.getPropertyValue("font-style") || "normal"};font-weight:${style.getPropertyValue("font-weight") || "400"};src:${embedded.join(",")}}`;
  } catch (error) { console.warn(error); return ""; } }));
  return faces.join("");
}

type Area = { x0: number; y0: number; width: number; height: number };

/** One sheet of the terrain as a picture of `area` (sheet units) `pixels` wide and tall. */
async function sheetPicture(live: SVGSVGElement, area: Area, pixels: { width: number; height: number }, defs: Element | null) {
  const copy = live.cloneNode(true) as SVGSVGElement, families = new Set<string>();
  copyStyles(live, copy, families);
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("viewBox", `${area.x0} ${area.y0} ${area.width} ${area.height}`);
  copy.setAttribute("width", String(pixels.width)); copy.setAttribute("height", String(pixels.height));
  copy.removeAttribute("class"); copy.removeAttribute("style");
  // Pictures on the sheet are blob URLs of this page, which a picture cannot reach.
  await Promise.all([...copy.querySelectorAll("image")].map(async (image) => {
    const href = image.getAttribute("href");
    if (href?.startsWith("blob:")) image.setAttribute("href", await inline(href));
  }));
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = await fontFaces(families);
  copy.prepend(style);
  // The glyphs a sheet's <use> point at, and the clip and filter it names, live in the page's defs.
  if (defs) copy.prepend(defs.cloneNode(true));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}

/**
 * The view as a canvas. `terrain` is the sheet's element in the page, `window` the part of the page that shows it, and `sheet` its size in units; what
 * of the sheet the window shows is saved, at twice the screen's resolution (less, where that would pass `MAX_SIDE`).
 */
export async function postcardCanvas(terrain: HTMLElement, view: HTMLElement, sheet: { width: number; height: number }) {
  await document.fonts?.ready;
  const box = terrain.getBoundingClientRect(), win = view.getBoundingClientRect(), k = box.width / sheet.width;
  if (!(k > 0)) throw new Error("The map is not shown.");
  const x0 = Math.max(0, (win.left - box.left) / k), y0 = Math.max(0, (win.top - box.top) / k);
  const x1 = Math.min(sheet.width, (win.right - box.left) / k), y1 = Math.min(sheet.height, (win.bottom - box.top) / k);
  const area: Area = { x0, y0, width: x1 - x0, height: y1 - y0 };
  if (!(area.width > 0 && area.height > 0)) throw new Error("The map is out of view.");
  const scale = Math.min(2 * k, MAX_SIDE / Math.max(area.width, area.height)), pixels = { width: Math.max(1, Math.round(area.width * scale)), height: Math.max(1, Math.round(area.height * scale)) };
  const canvas = document.createElement("canvas");
  canvas.width = pixels.width; canvas.height = pixels.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas.");
  context.fillStyle = palette.paper.base;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  const defs = document.querySelector(".map-defs defs");
  for (const layer of terrain.children) {
    if (layer instanceof SVGSVGElement) context.drawImage(await sheetPicture(layer, area, pixels, defs), 0, 0, pixels.width, pixels.height);
    else if (layer instanceof HTMLElement && layer.dataset.layer) {
      for (const element of layer.querySelectorAll("canvas")) {
        // Each canvas says where it lies on the sheet in percent of it.
        const { left, top, width, height } = element.style, at = (value: string, of: number) => parseFloat(value || "0") / 100 * of;
        const w = at(width || "100%", sheet.width), h = at(height || "100%", sheet.height);
        if (element.width && element.height) context.drawImage(element, (at(left, sheet.width) - x0) * scale, (at(top, sheet.height) - y0) * scale, w * scale, h * scale);
      }
    }
  }
  return canvas;
}

/** A file name for a book's title. */
export const slug = (title: string) => title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "map";

/** Makes the postcard and offers it for download as `postcard-<book>-ch<N>.png`. */
export async function savePostcard(terrain: HTMLElement, view: HTMLElement, sheet: { width: number; height: number }, book: string, chapter: number | undefined) {
  const canvas = await postcardCanvas(terrain, view, sheet);
  const blob = await new Promise<Blob>((done, fail) => canvas.toBlob((made) => made ? done(made) : fail(new Error("The picture could not be made.")), "image/png"));
  const link = document.createElement("a"), url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `postcard-${slug(book)}${chapter ? `-ch${chapter}` : ""}.png`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
