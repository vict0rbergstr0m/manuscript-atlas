# Places and generated map: plan

Status on 2026-12-11: **planned, nothing built**. This replaces the "Sketch map" part of `places-and-map-brief.md`. The nested places part of the brief still stands and is phase 1 here.

Reference: the working prototype at `docs/prototypes/self-drawing-map.html` (one HTML file, open it in a browser). Port its rules; don't copy its code style.

## What we are building
A map the author never draws. The author gives locations a **type** (sea, forest, mountains, city, inn…), a **position** and, for terrain, a **reach**. The app generates everything else:

- **World map.** Terrain types paint the ground around them. Coasts appear where water meets land. Rivers run downhill from high ground. Ports cut inlets to reach water. Roads connect settlements over the cheapest ground and cross rivers on bridges. Cities get walls around the places inside them. Icons fill the terrain. A "What the rules did" panel explains each result in plain sentences and warns about problems.
- **City map.** A city, town or port opens into its own map at four times the scale. Gates come from the world roads that reach it, water and rivers come from the world map, districts split the ground inside the walls, and fields and suburbs lie outside.

## Principles
1. **Only the author's inputs are stored.** The map is a pure, deterministic function of: the seed, plus each location's type, parent, position and reach. Generated geometry is never saved, so it can't go stale and needs no migration.
2. **The author layer owns the map.** Types, parents, positions, reach and the seed live in `*.author.json`. The AI may later *suggest* types and parents through the normal run review, but it never writes them directly. This matches `docs/agent/analysis.md`, where the AI cannot add or rename locations.
3. **One coordinate system.** Positions stay as 0–100 percentages, as today. An uploaded image and the generated map share the same pins, so switching backgrounds moves nothing.
4. **Stable by construction.** Each city's map has its own seed (world seed plus location id). Adding a place only changes the ground near it. A location the author has dragged is never moved by the generator.
5. **Rules explain themselves.** Every rule that changes the map adds a sentence to the log. Contradictions are warnings and are never corrected silently.

## Data model changes (`lib/schema/map.ts`, merged in `lib/schema/merge.ts`)
Each map location gets three optional fields:

| Field | Meaning |
|---|---|
| `type` | One of `sea, lake, forest, mountains, hills, marsh, city, town, village, port, castle, district, inn, temple, market, harbour, park, gate, building, room` (`building` and `room` exist for nesting only and don't draw) |
| `parentId` | Another location id, any depth. The merge drops it with a warning if it points to a missing location or forms a cycle. |
| `reach` | Terrain radius as a percentage of map width. Only used for terrain types. |

The map itself gets `background: "image" \| "generated"`, `seed` and `aspect` (10:7 by default).

- **Only real locations carry these fields.** A place that exists only as a scene label (a `name-<hash>` id) must first be promoted to a location. The existing add-location flow does this, and it keeps the old label as an alias so scene links still resolve. This settles the brief's question about stable IDs.
- **Terrain features are ordinary locations.** "The Ashwood" can be a story place and a map feature at once. The places list filters by type, so terrain added only to shape the map doesn't clutter it.
- **Children of a city keep world percentages**, with decimals. The city view is a zoomed window onto the same coordinates. This is why dragging a tavern in the city view also moves it on the world map.

## Code layout
- `lib/map-gen/`: pure TypeScript with no React and no `server-only`, so it runs on the client and in vitest.
  - `noise.ts`: seeded random numbers, value noise, fbm.
  - `mesh.ts`: jittered grid and Voronoi cells.
  - `world.ts`: elevation, water, port inlets, drainage, rivers, roads, bridges, walls, icon placement, rule log.
  - `city.ts`: sampling the world map, gates, main streets, districts, blocks, piers, fields.
  - `types.ts`: the output, as plain data (polygons, polylines, icon positions and log entries), not SVG strings.
- Dependencies: add `d3-delaunay`, `d3-shape` and `d3-polygon`. Today only `d3-force` is installed.
- `app/generated-map.tsx`: a client component that renders the output as SVG. It replaces the `<img class="map-background">` in `app/character-map.tsx` when `background` is `generated`. The character markers stay on top unchanged.
- Editing goes through the existing `PATCH /map-image` route, extended with `type`, `parentId` and `reach`. It keeps the revision check. A drag saves on pointer-up, not on every move.
- A build takes 25–55 ms in the prototype, so `useMemo` on the client is enough. Move it to a Web Worker only if real books turn out slower.
- Before writing any app code, read the relevant guide in `node_modules/next/dist/docs/`, as `AGENTS.md` asks. This Next.js version differs from older ones.

## Phases (each one can ship on its own)
1. **Types and nesting, with no map change.** Schema fields and merge validation. Type and parent pickers on the place page, breadcrumbs ("The Lantern › Northern slum › Vell"), and the places list as a tree. Scenes roll up into ancestors. Tests for the cycle and missing-parent cases.
2. **Generation engine.** Port the prototype into `lib/map-gen/` with vitest checks:
   - the same input gives the same output;
   - every port touches water;
   - every river ends in water or at the edge of the map;
   - each road that reaches a walled city gets exactly one gate;
   - a dragged location never moves.
3. **Generated world map.** A background choice (uploaded image or generated), type tools, dragging, the reach slider, the rules panel, and "New terrain noise". Character markers work on it unchanged.
4. **City view.** Opened from the place page or by double-clicking on the map, with a breadcrumb back to the world. Children with no position yet get a seeded spot inside their parent and are marked as placed automatically.
5. **The map follows the reading.** The chapter slider already reveals pins chapter by chapter (`revealedPlaces` in `app/map-data.ts`). The generator then builds only from the locations revealed so far, so the map grows as the story does and never shows spoilers. `visibleFromChapterId` applies here as well.
6. **AI suggestions.** The analysis run may propose a type and parent for existing locations, plus terrain hints such as "coastal" or "in a forest", from the text. They appear in the run diff for the author to accept or reject, and the author's choices win.
7. **Later.** Travel facts ("two days south of") with warnings when the story's travel doesn't fit the distances, SVG export, and the "Tidy places" screen from the brief.

## Decisions to make before phase 3
- **Parenting.** In the prototype, an inn placed near a city becomes part of it automatically. In the app, the recommendation is that the explicit `parentId` wins, and dropping a place near a city only *suggests* it ("Inside Vell?").
- **Background.** Keep the uploaded image as an option alongside the generated map, or retire it? The recommendation is to keep both, since they share pins.
- **Scale.** The prototype's scale bar is a placeholder. Decide whether the author sets the distance of one day's travel, or whether it waits for travel facts in phase 7.

## Known prototype weaknesses to fix while porting
- City blocks are Voronoi cells cut into lots: fine for a sketch, but not a real street plan.
- Small unwalled towns look thin next to the fields around them.
- Labels can overlap. A simple collision pass is needed once a real book has 60 or more places.
- The phone layout is untested.

## Decisions (2026-12-11, from the author)
These override anything above that disagrees.

1. **Generated map only.** The uploaded map image goes away: remove the upload UI, the image route and the image background. `map.image` stays in the schema, ignored, so old files still load.
2. **Every placed location has a type.** The type picks its icon and its rules. A location with no type is listed as "needs a type" and can't be placed until the author picks one.
3. **Drag from a list.** The Map page has a side list of locations, nested like the Locations page, showing which are placed and which aren't. The author drags them onto the map, and can create a new location (name, type, parent) right there.
4. **Children stay inside their parent.** A location with a parent can only be dropped inside that parent's area: a city's walls, or a forest's or district's reach. A drop outside snaps to the nearest allowed point and says so. A child with no position, whose parent is placed, is drawn at an automatic spot inside the parent and marked as such.
5. **Joining by dropping.** Dropping a location that has **no parent yet** near a city or town makes it part of that city or town (it gets the parent). A location that already has a parent keeps it.
6. **Real distances.** The map has a real width in kilometres (the author sets it; it defaults to 400 km). The scale bar shows kilometres. Road lengths are measured in kilometres, and travel time comes from speed, for example on foot about 30 km a day, on horseback about 60 km a day, by cart about 40 km a day, and by ship about 150 km a day. The rules log says things like "Vell to Merrow: 84 km by road, about 3 days on foot."
7. **Editing properties** (name, type, parent, description) stays on the location page. The Map page only links to it.

## Realms and regions (2026-12-11, next after city maps)
The author asked for kingdoms: Celum, where the story is set, and its neighbour Tristas.
- New types `realm` (kingdom, empire) and `region` (duchy, province) in a "Territories" group. They nest like other places: Celum › Duchy of Arn › Vell.
- A territory is drawn from what is inside it. Each realm claims the land cells nearest its placed settlements (city, town, village, port, castle, anywhere below it in the tree, plus its own marker). "Nearest" uses the road cost (a multi-source Dijkstra over the cell graph), so borders follow ridges, big rivers and marshes. Water is unclaimed. Land far from every settlement stays unclaimed.
- Drawing: a soft tint per realm, a dotted border along Voronoi edges between owners, a large spaced label, and fainter borders for regions inside their realm.
- Log: which feature a border mostly follows ("Celum and Tristas meet along the Greyspine").
- Dropping: a settlement with no parent dropped inside a realm's land joins it. A settlement already in another realm is not moved; the log warns instead.
- Reveal: realms appear with the chapter slider like other places (phase 5).

## Unnamed features, map size and zoom (2026-12-11, after realms)
- **Unnamed features.** Places that are not part of the story, such as a random village, lake, forest or ruin, are stored in `map.features` (`{ id, type, x, y, reach? }`), not as locations. They never appear on the Locations page, in search or in agent context. The Map page has an "Unnamed features" tray with one tile per type, which can be dragged out any number of times. The engine treats features like typed places but draws no label. "Make it a location" turns a feature into a real location at the same spot.
- **Roads.** A road feature `{ id, type: "road", fromId, toId }` joins two places or features. It is routed by the engine's road cost and comes on top of the automatic spanning tree. It is drawn by dragging from one marker to another in road mode.
- **Map size.** The map has `widthKm` and `heightKm`, and the sheet's aspect follows them. The mesh grid adapts so cells stay roughly square. Positions stay as percentages, so changing the size stretches the map; the setting says so.
- **Zoom.** Wheel and pinch zoom centre on the pointer, over a wider range. The compass and scale bar are overlays fixed to the view corner, outside the zoomed sheet, and the scale bar recomputes a round length (for example 100, 50, 20, 10, 5 or 1 km) for the current zoom. Small labels and inner places appear only past a zoom level where they are readable.
- **Search the Map page's list.** A search box above the side list matches names and aliases as you type, keeping the ancestors of a match visible. Filter chips: Not placed, Needs a type, Placed, Territories, Terrain, Settlements, Inside a place. `/` focuses the search and Esc clears it. Picking a placed result selects it and centres the view on it. A count such as "12 of 57" shows what the filter hides.

## Next after that: types and parents from the Update run (phase 6, 2026-12-11)
The author's book has about 60 locations with no type. The analysis run proposes, for each location without an author-set type or parent, a `type` and a `parentId` drawn from how the text describes it ("the tavern in the northern slum"). The proposals show in the run diff for the author to accept or reject; author values always win, and the agent never adds or renames locations. Once this is built, run it once on the author's book and leave the result waiting for review in the app. Do not write types straight into the author file.

Built (2026-12-11): `out/book.json` takes `locations: [{ id, type?, parentId? }]` (analysis.md, "Place types and parents"). The check rejects unknown IDs, types and parents and loops; applying writes them to the master's own locations, never over a type or parent the author set; the run page lists them under "Place types and parents" and the ones the author already chose under "Kept as you set them". Gap closed (2026-12-11): an Update can be started for places alone (`places` option beside backfill), and the run may propose for places that so far only appear as scene labels (their `name-<hash>` ID); applying makes them locations with the label as the name.

## Location conditions (2026-12-11, after the Update run suggests types; built 2026-12-11)
A location can carry conditions relative to other places: `conditions: { to, distance?: { min?, max?, unit: "km" | "days", mode?: "foot" | "horse" | "cart" | "ship" }, direction?: "n"|"ne"|"e"|"se"|"s"|"sw"|"w"|"nw", relation?: "across-sea" | "upriver" | "downriver" | "coast" | "in" | "in-sight" , quote? }[]`.
- Days convert with the travel speeds; distance is measured along the road-cost route, not a straight line. A direction is a 90° cone.
- **Checks:** the rules log reports each condition as met or names the gap ("Rivale is 40 km west of Collis Regis; the text says east.").
- **Allowed zone:** while dragging a place with conditions, the area meeting all of them is highlighted. Dropping outside is allowed and warns. Containment in a parent stays the only hard rule.
- **Auto-placement:** an unplaced place with conditions gets an auto spot that meets them, marked auto-placed.
- **Sources:** the author edits them on the place page; the Update run proposes them from the text with the quote, for review in the run diff (for example "A few days' ride away lay the town Collis Regis" → 2–4 days by horse from Mediara).
- These conditions also cover phase 7's travel checks (a scene where characters cover more ground than the days allow).

## Terrain shaped from several blobs (2026-12-11, next after unnamed features and zoom)
The author wants to shape the sea. A terrain location (sea, lake, forest, mountains, hills, marsh) and a terrain feature can carry extra blobs: `blobs: { x, y, reach }[]` next to its own x, y and reach, which stay the first blob. The engine paints the union of all blobs (each with the usual falloff and warped edge), so overlapping blobs merge into one coastline, range or wood. The label sits at the largest blob's pole of inaccessibility, and the log names it once. UI: the selected terrain's card has "Add blob"; its blobs show as handles that can be dragged, and each has a size slider and Remove. Saved through the map-places route. Existing single-point places are unchanged.
- **Realms and regions** take blobs too: each blob is land the realm claims outright (it seeds the claim like a settlement and wins its cells), so the author can pull a border out to a headland or across a pass.
- **Cities, towns, villages, ports and castles** take blobs too: on the world map the urban area, its houses and the wall hull cover the union of the blobs; in the city view the blobs shape the town's outline (wall and blocks), so a long riverside town or a town spilling over a hill can be drawn. Children stay clamped inside the union.
- **Then fill the author's book (author asked, 2026-12-11):** once conditions ship, read the book and write conditions straight into its author file through the app's edit code, each with the quote it rests on, and refresh types and parents for any locations added since. Back up the author file first and report every condition written.
- **Nothing marked "Edited by you" (author asked, 2026-12-11):** write the book's types, parents and conditions as an applied places-only Update run (the analysis layer), not as author edits. Move the earlier 60 type/parent entries written straight into the author file into that run and take them out of the author file. Only entries that differ from the backup taken before that write are moved; the author's own edits stay. Afterwards, load every page of the project and confirm no "Edited by you" label remains, reporting any that come from the author's own edits.

## Auto-placement rework and multi-select (2026-12-11, after zoom-aware labels)
Seen on the author's book: Collis Regis was never placed by hand, so it got an auto spot from its conditions, and then its 22 districts, inns and buildings were auto-placed across the world map with a 10 px spacing rule. Their hull became a palisade hundreds of km wide, labelled place by place. Spots also depend on every other spot, so placing one thing moves others.
- **World map:** places of the inside-a-place types (district, inn, temple, market, harbour, park, gate, building, room) are never auto-placed or drawn on the world map unless the author placed them there. A settlement's size comes from its type, reach and blobs, never from auto-placed children.
- **City view:** inner places are auto-placed in a structured, stable way. Districts take sectors around the centre (honouring direction conditions such as "north"), buildings sit inside their district, and rooms stay with their building (listed, not given a spot of their own). A spot depends only on the place's id, its parent and its siblings, so placing one thing never moves another.
- **Terrain sense:** auto spots for settlements avoid water and steep ground; terrain auto spots stay inside their parent.
- **Showing it:** auto-placed markers look provisional (faded, dashed ring). Their card has "Pin here", and the list has "Pin all suggested spots", which save them as real positions.
- **Multi-select:** on the Map page, a drag with Shift (or a "Select" mode button) draws a box, and Shift-click adds or removes one marker. The selection card lists what is chosen, with "Remove from map" (unplace locations, delete unnamed features and roads), "Move together" by dragging any selected marker, and "Pin" for auto-placed ones. Esc clears. Removing many asks once, naming how many places, features and roads will go.

## Terrain-preserving settlements (2026-12-11, supersedes island raising and port inlets)

- Cities should have substantial, uneven footprints rather than thin growth or circular walls.
- Settlements form on existing land only. They never alter elevation, raise islands, or cut inlets; coasts and rivers stay unchanged.
- A marker dropped in water stays where the author put it. The city grows on nearby land, or shows a warning when no land is close enough. The detailed city view must not invent a circular fallback or dry ground under the marker.

## Explicit land shaping

- **Land** is a terrain tile in **Unnamed features**, using the same movement, Reach, extra blobs, removal and optional promotion to a named location as other terrain.
- Land raises low ground through the sea into islands or extends existing shores, with warped edges and merged blobs. It leaves already higher ground alone rather than piling up hills.
- Generation order does not decide which feature wins: land raises seabed, then lakes carve into it. Removing Land restores the underlying terrain.
- Cities can grow on this explicitly created land without changing it.

## Population and density sizing (supersedes fixed-size cities and settlement Reach)

- Cities, towns, ports and villages use a physical area budget: population / density in people per km². Defaults apply immediately without rewriting stored locations; castles are unchanged.
- Population is an optional AI-estimable field on the location record and its page, proposed by Initial/Update runs for review. The map slider edits the same field with author precedence; resetting it restores the available analysis estimate. Density is a separate map setting.
- Defaults: village 500/1,000, town 5,000/5,000, city 30,000/10,000, port 10,000/7,500 (population/density). Sliders cover 50–1,000,000 people and 250–50,000/km². Density examples are illustrative settlement styles, not historical claims.
- Terrain-cost growth calibrates measured dry area to the budget, excludes water holes, and uses subpixel local precision. Blobs and placed inner locations guide shape but cannot force unlimited expansion. Outlying saved positions stay put and cause a warning.
- Too little connected land within reach produces a measured shortfall and capacity at the chosen density. No automatic density change or terrain raising occurs.
- Detailed city/town/port views fit the footprint; conversion, placement, buildings, containment and scale bars use the actual transform. The view stays steady while editing; Reset map fits the updated footprint again. World symbols stay schematic and legible without inflating the geographic footprint.

## Author-controlled roads and preferred crossroads

- Settlements and standalone buildings default to automatic world-road connections. Their map card can save `autoRoads: false` to exclude them from the automatic network without hiding the location, blocking passing roads, or preventing explicit author roads.
- This setting is map-owned, not an AI location proposal. It works for named locations, author additions and unnamed features, survives feature promotion, and uses the existing legacy/layered save paths.
- `crossroads` is a place/feature type for a draggable preferred road junction, not a river crossing. It draws a junction marker, can be named, and never becomes an automatic destination or changes terrain.
- For each road, routing compares the ordinary terrain-cost path with routes through preferred junctions. Choose the cheapest viable junction route within a 35% cost detour; reject loops and disconnected or wet junctions. A pair of shortest-path trees scores all junctions without a search per junction.
- Split the drawn road curve at its chosen junction so roads meet the actual marker instead of smoothing past it. The same geometry is used for world/city rendering, selection and road length.
- Existing maps with no controls retain their old road network. Unused/wet junctions and manual-only locations are explained in the map log.

## District walls (2026-12-13)

- A district can save `walled: true` ("Has its own wall" in the map card; edit kind `district-wall`, districts only, saved like `autoRoads`). In the city view `buildCity` takes the district's cells (plus any cells inside its extra blobs), traces the outline of the largest run as a closed loop, smooths it once and keeps it inside the outer wall. Gates sit where main streets cross it; blocks the line crosses are dropped. City view only.
