/**
 * Measures the map in the browser, for `cli/map-bench.sh`. MapCanvas loads this only when the address has `?bench`;
 * `&ablate=glyphs,filters,soft,grain,...` first takes those layers out of the page, to tell which one a cost comes from.
 * The result is one console line, `MAP-BENCH {json}`.
 */
/** The circle the drag follows, in pixels; each frame moves the pointer about 8 along it. */
const RADIUS = 150;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const frame = () => new Promise<number>((done) => requestAnimationFrame(done));

const round = (value: number) => Math.round(value * 100) / 100;
function percentile(sorted: number[], p: number) {
  return round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0);
}
function median(values: number[]) {
  return percentile([...values].sort((a, b) => a - b), 0.5);
}
function frames(intervals: number[]) {
  const sorted = [...intervals].sort((a, b) => a - b);
  return { count: sorted.length, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), max: round(sorted.at(-1) ?? 0), over33: sorted.filter((ms) => ms > 33).length };
}

const ablations: Record<string, (terrain: Element) => void> = {
  glyphs: (terrain) => terrain.querySelectorAll('[data-layer="glyphs"]').forEach((layer) => layer.remove()),
  filters: (terrain) => terrain.querySelectorAll("[filter]").forEach((element) => element.removeAttribute("filter")),
  soft: (terrain) => terrain.querySelectorAll("image").forEach((picture) => picture.remove()),
  grain: (terrain) => (terrain as HTMLElement).style.setProperty("--grain", "none"),
  clip: (terrain) => terrain.querySelectorAll("[clip-path]").forEach((element) => element.removeAttribute("clip-path")),
  roadhits: (terrain) => terrain.querySelectorAll(".road-hit").forEach((hit) => hit.remove()),
  labels: (terrain) => terrain.querySelectorAll("text.lbl").forEach((label) => label.remove()),
  roofs: (terrain) => terrain.querySelectorAll(".roof, .roof-shadow, .yard").forEach((roof) => roof.remove()),
  strokes: (terrain) => terrain.querySelectorAll<SVGPathElement>("path").forEach((path) => path.style.setProperty("stroke", "none")),
};

export async function runBench() {
  // `&life` measures with the animated life on: the choice lives in localStorage, so it is set and the page loaded again.
  if (new URLSearchParams(location.search).has("life") && localStorage.getItem("atlas-map-life") !== "on") { localStorage.setItem("atlas-map-life", "on"); location.reload(); return; }
  // `&reader` measures with the reader's map on, the same way.
  if (new URLSearchParams(location.search).has("reader") && localStorage.getItem("atlas-map-reader") !== "on") { localStorage.setItem("atlas-map-reader", "on"); location.reload(); return; }
  while (!document.querySelector(".map-terrain svg")) await wait(100);
  await document.fonts.ready;
  await wait(1500);

  const terrain = document.querySelector(".map-terrain")!, view = document.querySelector<HTMLElement>(".map-window")!;
  const ablate = new URLSearchParams(location.search).get("ablate")?.split(",").filter(Boolean) ?? [];
  for (const name of ablate) ablations[name]?.(terrain);
  if (ablate.length) await wait(1000);

  const counts: Record<string, number> = { total: 0 };
  for (const element of terrain.querySelectorAll("*")) {
    const tag = element.tagName.toLowerCase();
    counts[tag] = (counts[tag] ?? 0) + 1;
    counts.total++;
  }

  const box = view.getBoundingClientRect();
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;

  // Hit tests over a grid of the view; the second pass is the one reported.
  const hitTest = { median: 0, mean: 0, calls: 0 };
  for (let pass = 0; pass < 2; pass++) {
    const times: number[] = [];
    for (let row = 0; row < 10; row++) {
      for (let column = 0; column < 20; column++) {
        const x = box.left + box.width * (column + 0.5) / 20, y = box.top + box.height * (row + 0.5) / 10;
        const start = performance.now();
        document.elementFromPoint(x, y);
        times.push(performance.now() - start);
      }
    }
    hitTest.median = median(times);
    hitTest.mean = round(times.reduce((sum, ms) => sum + ms, 0) / times.length);
    hitTest.calls = times.length;
  }

  // A drag along a circle, one move a frame, with a hit test after each as a real mousemove has.
  const send = (type: string, x: number, y: number) => view.dispatchEvent(new PointerEvent(type, {
    pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, bubbles: true, cancelable: true,
  }));
  send("pointerdown", cx, cy);
  const panIntervals: number[] = [], hitTimes: number[] = [];
  let last = await frame(), angle = 0;
  for (const end = last + 3000; last < end;) {
    const now = await frame();
    panIntervals.push(now - last);
    last = now;
    angle += 8 / RADIUS;
    const x = cx + RADIUS * (Math.cos(angle) - 1), y = cy + RADIUS * Math.sin(angle);
    send("pointermove", x, y);
    const start = performance.now();
    document.elementFromPoint(x, y);
    hitTimes.push(performance.now() - start);
  }
  send("pointerup", cx, cy);
  // The camera commits 120 ms after the last move, and the tiles it needs are drawn then: this second is where the uploads are.
  const panSettle: number[] = [];
  last = await frame();
  for (const end = last + 1000; last < end;) {
    const now = await frame();
    panSettle.push(now - last);
    last = now;
  }

  // Twenty wheel steps, one a frame, and half a second for the zoom to settle.
  const wheelIntervals: number[] = [];
  last = await frame();
  for (let step = 0; step < 20; step++) {
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
    const now = await frame();
    wheelIntervals.push(now - last);
    last = now;
  }
  // The second after the last step holds the settle; its first half is also in `wheelFrames`.
  const zoomSettle: number[] = [];
  for (const end = last + 1000, half = last + 500; last < end;) {
    const now = await frame();
    if (last < half) wheelIntervals.push(now - last);
    zoomSettle.push(now - last);
    last = now;
  }

  console.log("MAP-BENCH " + JSON.stringify({
    url: location.pathname + location.search,
    counts,
    hitTest,
    panFrames: frames(panIntervals),
    panHitTest: { median: median(hitTimes), p95: percentile([...hitTimes].sort((a, b) => a - b), 0.95) },
    wheelFrames: frames(wheelIntervals),
    panSettleFrames: frames(panSettle),
    zoomSettleFrames: frames(zoomSettle),
  }));
}
