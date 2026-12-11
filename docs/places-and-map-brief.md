# Places and sketch map: brief for planning

Status on 2026-12-11: **on hold**, nothing below is built. Plan it, do not assume the ideas here are right.

Update: the map direction is decided. See `places-and-map-plan.md` and the prototype in `prototypes/self-drawing-map.html`; the "Sketch map" section below is superseded.

## The app
Manuscript Atlas: a local, single-user Next.js app for analysing a novel. See `README.md` and `AGENTS.md`.
- Chapters are Markdown files that the app only reads.
- AI runs are copy-paste: the app prepares a run folder, the author gives one prompt to an agent, the app validates, shows a diff and applies (`docs/agent/`).
- Data is layered: setup, AI analysis and author edits, merged at load. Author values always win (`lib/schema/merge.ts`).

## Places today
- Derived from scene `place` labels, map pins, chapter `mentionedPlaces` and author-added locations (`lib/places.ts`).
- A place that was only derived has an ID made from a hash of its name.
- The author can add, edit, rename, merge and remove locations; places have aliases and descriptions with a spoiler cutoff.
- No hierarchy, no type, no relations between places.
- Map: an optional uploaded image with pins at x/y percentages; characters are shown by chapter (`app/character-map.tsx`, `app/map-data.ts`). It is being moved to its own section on the home page.

## The author's request
"Smarter location handling": for example, a tavern is inside the northern slum, which is inside the city. Also asked whether there is a smart way to build a map iteratively, and whether it would be generated as places are placed.

## Real data (one book, about 30 chapters)
- 57 distinct scene location labels and about 10 places that are only mentioned. No map pins yet.
- Labels are messy: parts of one site ("Barracks", "Barracks yard", "Barracks office"), duplicates under two names, several places in one label ("Streets, fountain and old wall"), journeys ("Road into <city>"), and non-places ("Planning notes", from notes in chapter files that are not inside `%%`).

## Ideas proposed so far
**Nested places** (the author said yes to this, then paused)
- Optional `parent` (any depth) and `type` (city, district, building, room).
- Breadcrumbs; places list as a tree; scenes roll up into ancestors; unpinned places show at the nearest pinned ancestor; the continuity run gets the hierarchy.
- A "Tidy places" screen suggesting nesting, duplicates, splits, journeys and non-places, accepted one by one.
- The AI proposes parents on updates; the author's choices win.

**Sketch map** (not approved)
- A diagram, not an illustrated map. Places are drawn inside their parents and laid out automatically (`d3-force` is already a dependency).
- Dragging a place fixes it; fixed places never move on their own; children follow their parent.
- Facts such as "X is two days south of Y" position unfixed places; conflicts are warned about, not auto-corrected.
- New places from AI updates appear inside their parent or in an unplaced tray; the layout does not shift.
- Warn when travel in the story does not fit distances; export to trace in a drawing tool.

## Open questions
- Is a built-in sketch map worth it compared with uploading a map from Azgaar, Watabou, Inkarnate or Wonderdraft and pinning places on it?
- How do the sketch map and an uploaded image relate: separate views, or the sketch as a starting background?
- Do cities need their own nested maps?
- How should distances, directions and travel time be stored, and who enters them (author, AI, both)?
- How are stable IDs kept when a derived place gets a parent or is renamed?
- How do spoiler cutoffs apply to the hierarchy?

## References (seen only as search excerpts)
- https://arxiv.org/pdf/2309.15242v4 (maps generated from story text constraints, for games)
- https://www.campfirewriting.com/interactive-maps
- https://direct-delete-games.itch.io/wayfinder
