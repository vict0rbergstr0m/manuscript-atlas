# Places and map: handoff (2026-12-11)

This is for the next AI picking up this work. The spec is [places-and-map-plan.md](places-and-map-plan.md). Its "Decisions (2026-12-11)" section and every dated section after it are the author's decisions and override older parts. The standalone reference prototype is [prototypes/self-drawing-map.html](prototypes/self-drawing-map.html).

## Where things are

- **Branch:** `places-and-map`, pushed to origin. It has not been merged into `main`, and there is no pull request yet.
- **Checks:** `npm run check` (types) and `npm test` (vitest, 329 tests at the last commit). Both pass at HEAD.
- **Before writing Next code:** read `AGENTS.md`. This Next.js (16.5) differs from older versions; read `node_modules/next/dist/docs/` first.
- **Dev server:** usually already running on 127.0.0.1:3000. It shows the bundled read-only demo (`examples/lantern-archive.json`), so the editing UI can't be clicked through there.

## Done and committed

In order:

1. Place types and parents (`lib/schema/place-types.ts`, `lib/place-tree.ts`, the place pages).
2. The map engine `lib/map-gen/` (Voronoi world, terrain, rivers, roads, walls, log).
3. The `/map` page with drag and drop (`app/map/`).
4. City maps (`/map?city=<placeId>`).
5. Realms and regions with borders.
6. Unnamed features and roads, width and height in km, pointer zoom with an overlay compass and scale bar, and search and filters in the map list.
7. Blobs: several circles per terrain, realm or settlement.
8. Update runs propose types, parents and conditions, including for label-only places, plus a places-only run.
9. Location conditions (distance, direction and relation, checked, shown as an allowed zone while dragging, used for auto-placement).
10. The "Edited by you" label removed from location pages.
11. A Characters switch on the map.
12. Labels that keep their screen size, detail by rank (`lib/map-gen/detail.ts`), label collision culling, and a "← World map" button plus Backspace in the city view.

## Next task: auto-placement rework and multi-select (not started)

A Sonnet agent was started on the plan section **"Auto-placement rework and multi-select"**, then stopped before it changed any file. The working tree is clean at the handoff commit, so start this from scratch. The plan section states the bug and the fix; in short:

- **The bug, seen on the author's book:** Collis Regis was never placed by hand, so it got an auto spot from its conditions. Then its 22 districts, inns and buildings were auto-placed around it on the world map by rejection sampling (`layout()` in `lib/map-gen/layout.ts`) with a 10 px spacing rule against every other spot. The town's wall hull is drawn around them, so it grew hundreds of km wide and was covered in labels. Because each spot depends on all the others, placing one thing moves others.
- **World map:**
  - never auto-place district, inn, temple, building or room;
  - auto-placed children never shape a settlement's hull, houses or size;
  - auto spots for settlements avoid water and steep ground.
- **City view (`buildCity` in `lib/map-gen/city.ts`):**
  - stable, structured auto-layout: districts in sectors around the centre that honour direction conditions, buildings inside their district, rooms with no spot of their own;
  - a spot depends only on the place's id, its parent and its sorted siblings.
- **UI:** auto-placed markers look provisional (faded, dashed ring), with "Pin here" on the card and "Pin all suggested spots" in the list.
- **Multi-select:**
  - Shift-drag a box, or use a "Select" toggle, and Shift-click to toggle one marker;
  - the selection card has "Remove from map" (one confirmation naming the counts), "Pin", and moving all selected markers together;
  - Esc clears the selection;
  - prefer a batch edit in `app/map-places/route.ts`, so the whole change is one save and one revision.
- **Tests:** add the ones listed in the plan section. Then run `npm run check` and `npm test`, look at `/map` and `/map?city=map-lantern-harbor`, draw the author's map with `.local/render-book-map.tsx` to confirm Collis Regis no longer balloons, and commit.

## Left to do (see the plan)

- **Phase 5:** the map grows as you read. The chapter slider reveals places and realms only once the story reaches them.
- **Phase 7:**
  - travel checks for scenes (characters covering more ground than the days allow);
  - exporting the map as an image;
  - a tidy-places helper (duplicates such as "The village" vs "The village under the canopy").
- **Known weaknesses:**
  - a realm label can overlap other labels;
  - `allowedArea` and `joinTarget` ignore condition-only auto spots;
  - no browser test of the editing flows (drag, type select, new location, reach, blobs, road mode, tray), which needs an editable project.
- **Merging:** when the author is happy, open a pull request from `places-and-map` into `main`.

## The author's book (real data; be careful)

- **Project:** `/home/victor/My-Obsidian-Vault/Reverence-book/Book 1 - The Tragedy of Gabriel/Manuscript Atlas/manuscript.json`. The setup, author and findings files sit beside it. `.local/agent-target.json` names it.
- **Read-only:** treat the manuscript (chapters) as read-only. Never write the master by hand.
- **Place data so far:** types, parents and 6 conditions went in as an applied places-only Update run (`runs/2026-12-11_2007-update`, backup `history/…2007-apply`). It is AI data and deliberately not author edits.
- **Ten places stay the author's own,** with their type stored inside the author-added record, which is not an override, so they show no "Edited by you": Celum, Tristas, both Cindirs, Tavern on the plaza, Infirmary tent, Streets and fountain, Southern food line, Along the old wall, and Caleb's doorstep.
- **Seven places are untyped:** the camps, "On the march", "Road into Collis Regis", and two non-places.
- **The author placed** Celum, Tristas, Mediara, Cindir and a Sea, plus a road. Collis Regis is not placed; it is auto-placed from its conditions.
- **Viewing the map outside the app:** `.local/render-book-map.tsx` (gitignored) draws the book's generated map to HTML. Run it with `npx tsx` and a tsconfig that maps `server-only` to its empty stub and sets `jsx: react-jsx`. It also prints the rules log.

## How the author wants the work done

- **Commit and push in stages** on `places-and-map`, after each reviewed piece.
- **Bulk data goes in as an applied run:** data written into their project must never show as "Edited by you". Prepare a run with `prepareRun(master, "update", now, { places: true })`, write `out/book.json` (keep every record from `previous`, add `locations` proposals with quotes) and `out/report.md`, validate with `npm run atlas -- validate <run folder>`, then apply with `applyRun`. Try it on a copy first (set `ATLAS_SOURCE_DIR` and `ATLAS_STATE_DIR` to the copy's folder) and check that `provenance.records` has no location fields.
- **Only touch the author's own edits when asked:** remove type, parent or similar entries from the author file only when they came from an AI, and back up first.
- **Bulk changes to their data are allowed when they ask,** but report every change and how to undo it.
- **Small, clear UI:** plain wording, labels that stay readable, no clutter at far zoom levels.
