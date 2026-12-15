# Analysis runs (initial and update)

Read [common.md](common.md) first.

## What `context.json` holds

- `previous`: your records so far. Keep their IDs.
- `current`: what the author sees, which is `previous` with their changes. Do not copy their changes into your output.
- `authorEdits`: those changes. The author's value always wins in the app, so describe the story as you read it.
  - The same rules hold for `threads`, `facts`, and `objects` the author added: never define them yourself.
  - `added`: records the author wrote (IDs starting `a-`). You may refer to them by ID (a scene's `povId` and `characterIds`, a plotline's `characterIds`, a location ID, a plotline in a connection), but never define them: no record with an `a-` ID, and no new record of your own for the same character, term, or plotline.
  - `merged`: `"character:x": "character:y"` means the author considers x and y one. Keep both records of yours, with their IDs; the app shows them as one. Prefer y when you refer to the person or place.
  - `removed`: records the author hides. Keep yours as before; do not retire them for this reason, and do not bring them back under a new ID.
- `categories`: the author's arc categories, each with what belongs in it.
- `guidance`: see [common.md](common.md).
- `locations`: the location IDs you may use. You cannot add or rename locations; describe other settings in `place`. Each shows its `type`, `parentId`, `conditions` and estimated `population` as the author sees them now, and `authorSet` lists the ones the author chose. Entries with `"label": true` are places that so far only appear as the `place` of scenes: use their IDs only in `locations` proposals below (never as a scene's `locationId`); proposing for one makes it a location. See "Place types and parents" and "Place conditions" below.
- `dismissedFindings`: points the author has already rejected. Do not raise them again.

## Scope

- **Initial:** every chapter is required. Read them in order. Calibrate scene boundaries and level of detail on the opening before continuing.
- **Update:** write only the required chapters (new or changed text); the app carries the others forward. Read the diff, then the changed chapter, and any earlier text you need to judge consequences. If a change alters a scene in another chapter, you may write that chapter too. If no chapter is required, the categories changed: refit the plotlines.

`out/book.json` always holds the **complete** whole-book lists, including records you did not change.

**Update with story details added.** The prompt may name chapters whose text is unchanged (`backfill` in `request.json`). Write each of them again: keep what its records in `previous` say and add the story details below, including `purpose`, `storyOrder`, and `storyDay` or `storyPeriod` for every scene. `previous` is not in the output format: leave out the fields the app owns (a chapter's `title`, `sourcePath`, `sourcePaths`, and `wordCount`, a scene's `chapterId`), and add `startQuote` to scenes from an older analysis that have none. Then complete `threads`, `facts`, and `objects` from the whole book.

You find the characters yourself. The author supplies chapters and categories, not a cast.

## Output files

### `out/chapters/<chapter id>.json`

```json
{
  "id": "arrival",
  "summary": "One line on what changes in this chapter.",
  "readingExperience": {
    "tension": { "score": 3, "reason": "One sentence.", "sceneIds": ["arrival-quay"] },
    "pace": { "score": 2, "reason": "One sentence." }
  },
  "mentionedPlaces": ["Places named but not visited in this chapter"],
  "scenes": [
    {
      "id": "arrival-quay",
      "title": "At the quay",
      "startQuote": "The exact first words of the scene",
      "povId": "ada",
      "characterIds": ["ada"],
      "time": "Dusk",
      "place": "The quay",
      "goal": "What the viewpoint character wants",
      "change": "What is different at the end",
      "readerNote": "What the reader knows, expects, or wonders at the end",
      "excerpt": "A short exact quotation of significant evidence"
    }
  ]
}
```

- Scenes are in reading order. Use marked scene breaks when present and mention consequential inferred boundaries in the report.
- `startQuote` and `excerpt` must be copied exactly from the chapter copy named under `read`, including its quotation marks and apostrophes. Leave out Markdown marks.
- `characterIds` are the characters on the page. `povId`, `time`, `place`, `excerpt`, `mentionedPlaces`, and each reading score are optional.
- `locationId` (scene) and `primaryLocationId` (chapter) must come from `context.json` `locations`. Otherwise leave them out and describe the setting in `place`.
- Do not add other fields. Chapter titles, order, files, and word counts belong to the app.

## Story details

These help the author see the shape of the story. Fill in what the text supports and leave out what it does not.

Scene elements (in each scene of a chapter file):

```json
{
  "purpose": "What the scene is for in the book",
  "conflict": "What stands against the viewpoint character here",
  "outcome": "How that comes out",
  "openingHook": "What pulls the reader in at the start",
  "closingHook": "What carries the reader on from the end",
  "storyOrder": 40,
  "storyDay": 4,
  "timeOfDay": "before-dawn",
  "storyTime": "Two days later, before dawn",
  "storyCertainty": "inferred",
  "approximate": false
}
```

- `storyOrder` places the scene in story time: a smaller number happens earlier, equal numbers at the same time. Only the order matters. Leave gaps (10, 20, 30) so later scenes fit between; on an update, keep the numbers of other chapters in `previous` and fit yours among them. A flashback gets the number of when it happens, not of where it is read. A scene that is mostly memory is placed by its present.
- `storyDay` is the calendar day the scene happens on, as a whole number: Day 1 is the first scene of the main story, scenes on the same day share the number, and days with no scene are skipped over (a scene three weeks after Day 4 is about Day 25). Count from what the text says; where it only suggests, estimate and set `approximate` to `true`. Something earlier that still belongs to the main story may be Day 0 or negative.
- `storyPeriod` is for backstory that does not sit on those days: a short name such as "The king's childhood", spelled the same on every scene of the period. A scene has `storyDay` or `storyPeriod`, never both.
- Days follow `storyOrder`: a later day never has a smaller number, and every period scene has a smaller number than every scene with a day. Periods are ordered by their `storyOrder`.
- `timeOfDay`, where the text shows it: `before-dawn`, `dawn`, `morning`, `midday`, `afternoon`, `evening`, or `night`. A day runs from midnight to midnight.
- Give every scene a `storyDay` or a `storyPeriod`. On an update, keep the days and period names of other chapters in `previous`. `current` and `authorEdits.timeline` may show the author's own Day 1, gaps, or period names: do not copy them.
- `storyTime` is a short note as the book would put it. `storyCertainty` is `stated` (the text says), `inferred` (you worked it out), or `unclear`.

Three whole-book lists in `out/book.json`:

```json
{
  "threads": [
    { "id": "wick", "title": "The cut wick", "setup": "A fresh wick lies where the book was.", "openedSceneId": "arrival-quay",
      "status": "paid-off", "closedSceneId": "steps", "payoff": "It came from the lighthouse." }
  ],
  "facts": [
    { "id": "spare-key", "fact": "Ivo has a second key to the drawer.", "readerSceneId": "steps",
      "knows": [{ "characterId": "ivo" }, { "characterId": "ada", "sceneId": "steps", "how": "He shows it to her" }] }
  ],
  "objects": [
    { "id": "ledger", "name": "The ledger", "description": "The book of debts.",
      "events": [{ "sceneId": "arrival-quay", "state": "Missing" }, { "sceneId": "steps", "holderId": "ada", "state": "Wet" }] }
  ]
}
```

- **Threads** are promises the story makes: a question, a threat, an object or detail that asks to matter later. `status` is `paid-off` (give `closedSceneId`), `open` (still live where the draft ends), or `abandoned` (dropped, and the story has moved past where it would be answered). Only a paid-off thread has `closedSceneId`.
- **Facts** are pieces of knowledge that matter to what people do. `knows` has one entry per character, for when they first learn it: `sceneId`, and `how` in a few words. Leave `sceneId` out if they knew before the book begins. `readerSceneId` is where the reader learns it; leave it out if the reader is never told.
- **Objects** are things whose whereabouts matter. One event per scene where who holds it or its state is shown or changes, giving how the scene leaves it: `holderId`, `state`, or both.
- These lists are optional keys; on an update, every record in `previous` must still be there or be retired.

## Place types and parents

For each location in `context.json` `locations`, propose a `type` and a `parentId` where the text says what the place is and what it lies inside ("the tavern in the northern slum"). Skip a field listed in the location's `authorSet`, and skip anything the text does not show. A location with no type may stay without one. Never add, rename, or merge locations for this (a separate places run finds duplicates): use only IDs from `locations`.

Types, by `id`:

- `realm` (kingdom, empire) and `region` (duchy, province, county): territories. Realms hold regions, regions hold settlements.
- `city`, `town`, `village`, `port`, `castle`: settlements. A `castle` may also lie inside a city (its parent), where the city view draws it as a keep with towers and a curtain wall.
- `crossroads`: a road junction, used as a preferred routing point. It is not a bridge or ford and does not imply a settlement.
- `poi`, `monument`, `fountain`, `statue`: sights. A point of interest, or a monument (an obelisk, a memorial, a standing stone; use `fountain` or `statue` when it is one of those). They may stand inside a settlement or out in the land, and are drawn as a marker.
- `district`, `inn`, `temple`, `market`, `harbour`, `park`, `gate`, `building`, `room`: places inside another place (a quarter, a tavern, a cathedral or chapel, a market square, a harbour, a park or garden, a city gate, a house, a chamber). Their parent is usually a settlement, or a district or building. In the city view the temple, market, harbour, park and gate (and a castle) are drawn as buildings or areas of their own.
- `land`, `sea`, `lake`, `forest`, `mountains`, `hills`, `marsh`: terrain.

`parentId` is the location this one lies inside: an inn in a district, a district in a city, a city in a region or realm. Use it only when the text says so. A parent must be another location in the list, never the place itself, and parents must not form a loop (A inside B inside A). The validator rejects unknown types, unknown parents, and loops.

Write the proposals as `locations` in `out/book.json` (below). The ID of a `label` place can be proposed for, and used as a `parentId` or a condition's `to`, like any other. On an update, list only places you are proposing for or changing; those you leave out keep their values.

### Estimated population

For a `city`, `town`, `port` or `village`, you may also propose `population`: a rounded whole-number estimate from 50 to 1,000,000 people. Use an explicit count when the text gives one; otherwise make a cautious estimate from the settlement's described extent, households, crowd sizes, institutions and role. Do not invent a census or treat the type alone as evidence for a precise count. If the manuscript gives too little indication, omit the field; the map can use a clearly labelled type preset.

The estimate is stored on the location and shown on its page; the map's population slider edits the same value. Skip `population` when it is in `authorSet`. Never change the author's estimate. Proposals are reviewed and applied like types and parents, and omitted populations keep their existing values. A proposal containing only `id` and `population` is valid for an existing settlement with a known type. For example: `{ "id": "vell", "type": "city", "population": 30000 }`.

## Place conditions

Where the text says where a place lies relative to another, propose `conditions` on it, in the same `locations` entry. Each condition is measured from another place (`to`, an ID from `locations`) and carries `quote`, the words of the text it rests on. The app checks the map against them and, where a place has no spot, puts it where they hold.

```json
{ "id": "collis-regis", "conditions": [
  { "to": "mediara", "distance": { "min": 2, "max": 4, "unit": "days", "mode": "horse" }, "direction": "e", "quote": "A few days' ride east lay the town Collis Regis" }
] }
```

- `distance`: `min` and/or `max`, with `unit` `"days"` or `"km"`, and `mode` `"foot"`, `"horse"`, `"cart"` or `"ship"` (the way the text travels it; days default to foot). The app converts at 30 km a day on foot, 40 by cart, 60 on horseback and 150 by ship, and measures along roads or sea, not in a straight line. Turn vague words into a range wide enough to hold what the text means: "a few days' ride" is 2–4 days by horse, "a day's walk" is 0.5–1.5 days on foot, "an hour away" is up to 0.2 days. Use `km` only when the text gives kilometres or miles (1 mile is 1.6 km).
- `direction`: `n`, `ne`, `e`, `se`, `s`, `sw`, `w` or `nw`, as seen from `to`: "east of", "north of", "up the coast to the northeast". It means a 90° cone, so use it only when the text names a direction.
- `relation`: `across-sea` ("across the sea from"), `coast` (on the coast of `to`, a sea or lake), `upriver` or `downriver` (along a river's flow from `to`), `in` (inside `to`: a forest, a city, a kingdom), `in-sight` (close enough to see: under about 30 km, with no mountain between).
- A condition needs at least one of `distance`, `direction` and `relation`. Use only what the text supports: if it gives a direction but no distance, give only the direction. Do not guess a distance from a map you imagine.
- One entry per fact, and keep each `quote` short and exact. Skip a place whose `authorSet` has `conditions`: the author's conditions are never overridden, and a condition about the same place as one of the author's is not needed.
- `to` cannot be the place itself, and must be an ID from `locations`. The validator rejects both, and bad numbers (a `min` above the `max`, a negative distance).

### `out/book.json`

```json
{
  "genre": "Historical mystery",
  "tense": "Past",
  "pov": "Third person limited, alternating",
  "characters": [
    { "id": "ada", "title": "Dr.", "name": "Ada Vell", "aliases": ["Ada"], "role": "", "startingSituation": "", "goal": "", "pressure": "",
      "latestState": "", "turningPoints": [{ "sceneId": "arrival-quay", "description": "" }] }
  ],
  "plotlines": [
    { "id": "debt", "title": "The debt", "category": "main-story", "characterIds": ["ada"],
      "beats": [{ "sceneId": "arrival-quay", "kind": "start", "summary": "" }] }
  ],
  "plotConnections": [],
  "acts": [],
  "glossary": [{ "id": "ledger", "term": "Salt ledger", "definition": "A book of debts.", "visibleFromChapterId": "arrival" }],
  "placeAliases": { "The quay": ["the dock"] },
  "locations": [{ "id": "quay", "type": "port", "parentId": "vell", "conditions": [{ "to": "grey-reach", "relation": "coast", "quote": "the quay on the Grey Reach" }] }],
  "retired": [{ "id": "old-id", "reason": "Why it is gone", "replacedBy": "new-id" }]
}
```

Every top-level key shown above is required; use empty lists and an empty object where there is nothing. `threads`, `facts`, `objects` (above), and `locations` (place types, parents and conditions) may be left out when there are none.

- **Book facts.** `genre`, `tense`, and `pov` are your reading of the text. The author does not supply them.
- **Titles.** `title` holds the rank, honorific or order the book puts before a name ("Sir", "Reverend Guard"), and `name` is the name without it: `"title": "Sir", "name": "Davos"`. Leave `title` out when there is none, and keep descriptions of people who are not named whole in `name` ("The head nurse", "Tobi's father"). The app puts the two together and matches "Title Name", so `aliases` is for the other forms.
- **Characters.** Use empty strings where the text gives no reliable answer. Record in `aliases` every form the prose uses to name the character, spelled as in the text: bare first names and surnames, nicknames, title-and-name forms, and false or former names. Check each chapter for forms you have not listed. Name matching in the app relies on them.
- **Plotlines.** `category` is the `id` of an entry in `context.json` `categories`, chosen by its name and description; leave it out if none fits and say so in the report. One beat per scene, one `start` at the first, and a `resolution` only where the draft shows an ending, as the last beat. Beat kinds: `start`, `development`, `turn`, `resolution`.
- **Connections.** `{"kind":"crossover","sceneId","plotIds","summary"}` or `{"kind":"merge","sceneId","sourcePlotId","targetPlotId","summary"}`. Each plot involved needs a beat at that scene. A merged plot has no later beats; its target continues.
- **Acts.** `{"id","title","startChapterId","endChapterId"}`, only for divisions the manuscript or the author states. Acts do not overlap.
- **Glossary.** Important in-world terms. Set `visibleFromChapterId` when a definition depends on something revealed later.
- **Place aliases.** Spellings of a place found in the prose, keyed by its main name.

## IDs

Letters, digits, `-`, and `_`. IDs starting `a-` belong to the author: do not begin a new ID with `a-`, even from a title that starts with "A". Keep every existing ID from `previous` through renames and rewrites. If a record is truly gone (removed, or two merged into one), list it in `retired` with a reason, and `replacedBy` when another record takes its place. A scene can be retired only in a chapter you write. Never silently drop an ID, and never reuse one for something else.

## Tension and pace

Integers from 1 to 5, scored on what a first-time reader knows by the end of the chapter, with the same anchors throughout.

| Score | Tension | Pace |
| --- | --- | --- |
| 1 | Little unresolved pressure or anticipation. | Dwells on reflection or aftermath; very little changes. |
| 3 | A clear open question or meaningful stakes. | Developments alternate with room to absorb them. |
| 5 | Urgent, consequential uncertainty dominates. | Decisions, discoveries, or reversals in quick succession. |

## `out/report.md`

Short: what you read, what changed, uncertainties (especially ambiguous scene boundaries or identities), and the few findings most likely to change a revision decision, each with its chapter and a short quotation.
