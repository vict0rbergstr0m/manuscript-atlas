# Places runs

Read [common.md](common.md) first.

## What this run is

You read the whole book, only for its places, and write three things: where places lie (**conditions**), what lies inside what (**type, parent, estimated population**), and which places are **duplicates** or **not places** (merges and removals). No chapter is rewritten and no scene changes. The author reviews every merge and removal one by one.

Read every chapter copy (`snapshots[].read` in `request.json`). Searching them is better than skimming: look for travel times, directions, "inside", "on the coast", "across the sea", "in sight of", and for the same place under different names.

## What `context.json` holds

- `locations`: every place there is. Each shows, as the author sees it now, `name`, `aliases`, `type`, `parentId`, `conditions` and `population`; `chapters`, `scenes` and `labels` (the chapter and scene IDs that use it, and the `place` names those scenes give it); and `authorSet`, the fields the author chose (never propose those). `touched` is present when the author has added, edited, described, merged, removed or brought back the place: **leave every touched place alone**, in conditions, parents, merges and removals. `placed: true` means the author pinned it on the map, and `notes` lists other things they did around it (a road drawn to it, a scene, chapter or character pointed at it). These do not block a merge or removal, which carries them along (a pin moves to the place it merges into if that has none, otherwise it is dropped), but take extra care: merge or remove such a place only when you are sure, and say so in the report. Entries with `"label": true` are names that so far appear only as a scene's `place`: you may propose for one (it becomes a location) or use its ID as a parent or a condition's `to`, but you cannot merge or remove it.
- `previous`: earlier merges (`placeMerges`) and removals (`placeRemovals`) of this kind. Those places are already gone from `locations`.
- `authorEdits`: what the author added, removed, merged or brought back. `guidance`: see [common.md](common.md).

## Conditions

Where the text says where a place lies relative to another, propose `conditions` on it, in a `locations` entry. Each condition is measured from another place (`to`, an ID from `locations`) and carries `quote`, the words of the text it rests on, copied exactly and kept short. The validator checks that the quote is in the chapters.

```json
{ "id": "collis-regis", "conditions": [
  { "to": "mediara", "distance": { "min": 2, "max": 4, "unit": "days", "mode": "horse" }, "direction": "e", "quote": "A few days' ride east lay the town Collis Regis" }
] }
```

- `distance`: `min` and/or `max`, with `unit` `"days"` or `"km"`, and `mode` `"foot"`, `"horse"`, `"cart"` or `"ship"` (the way the text travels it; days default to foot). The app converts at 30 km a day on foot, 40 by cart, 60 on horseback and 150 by ship, and measures along roads or sea. Turn vague words into a range wide enough to hold what the text means: "a few days' ride" is 2–4 days by horse, "a day's walk" is 0.5–1.5 days on foot. Use `km` only when the text gives kilometres or miles (1 mile is 1.6 km).
- `direction`: `n`, `ne`, `e`, `se`, `s`, `sw`, `w` or `nw`, as seen from `to`. It means a 90° cone: use it only when the text names a direction.
- `relation`: `across-sea`, `coast` (on the coast of `to`, a sea or lake), `upriver` or `downriver`, `in` (inside `to`), `in-sight` (close enough to see, under about 30 km).
- A condition needs at least one of `distance`, `direction` and `relation`. Use only what the text supports; do not guess a distance from a map you imagine. One entry per fact.
- `to` cannot be the place itself. Skip a place whose `authorSet` has `conditions`.

## Types, parents and population

Propose a `type` and a `parentId` where the text says what a place is and what it lies inside ("the tavern in the northern slum"). Skip a field in `authorSet`, and skip what the text does not show. Refine a parent only when the text says so.

- `realm` (kingdom, empire) and `region` (duchy, province, county): territories.
- `city`, `town`, `village`, `port`, `castle`: settlements. A `castle` may lie inside a city.
- `crossroads`: a road junction. `poi` (a point of interest), `monument` (any monument or landmark), `fountain`, `statue`: sights, in a settlement or out in the land.
- `district`, `inn`, `temple`, `market`, `harbour`, `park`, `gate`, `building`, `room`: places inside another place.
- `land`, `sea`, `lake`, `forest`, `mountains`, `hills`, `marsh`: terrain.

`parentId` is the place this one lies inside; it must be another place in `locations` (not itself), and parents must not form a loop. For a `city`, `town`, `port` or `village` you may add `population`, a rounded whole number from 50 to 1,000,000: an explicit count when the text gives one, otherwise a cautious estimate from its described extent, crowds and institutions, or leave it out.

## Merges

Merge two locations only when they are the same place: one place under two names or spellings, or a generic name and a specific one for the same spot ("the keep" and "Reverends' keep"). Merging `id` into `into` shows `id` as part of `into`: its scenes, children, conditions, roads, description and name move to `into`, and its name becomes an alias. Give a short `reason`, and a `quote` showing both names for one place when the text does.

Keep `into` the better-named place. Each merge is one step: `into` must not itself be merged or removed. Similar names are not enough: two villages called alike, a castle and the city around it, or a place and a part of it are different places.

## Removals

Remove only what is not a place at all (a direction, "outside", "the road" as a generic), or a one-off mention with no story role, no scenes worth keeping, and nothing inside it or measured from it. A removed place is hidden and what lay inside it moves up. When in doubt, keep it, and say so in the report.

## Be conservative

The author reviews every merge and removal, but a wrong one costs their time. Skip anything doubtful and list it in the report instead. Never merge or remove a place `touched` marks, and be extra careful with one marked `placed`, or one with an ID starting `a-`.

## Output: `out/places.json`

```json
{
  "locations": [
    { "id": "collis-regis", "type": "town", "parentId": "reverend-march", "population": 4000,
      "conditions": [{ "to": "mediara", "direction": "e", "quote": "A few days' ride east lay the town" }] }
  ],
  "merges": [
    { "id": "the-keep", "into": "reverends-keep", "reason": "Both are the keep above the harbour.", "quote": "the keep, Reverends' keep to the old" }
  ],
  "removals": [
    { "id": "outside", "reason": "A direction, not a place." }
  ]
}
```

All three lists may be empty. In `locations`, list only places you propose for; give each at least a type, a parent, conditions or a population. A place you merge or remove cannot also appear in `locations`, nor be used as a parent or a condition's `to`: use the place it merges into. The validator rejects unknown IDs, a merge or removal of a touched place or a scene name, merge chains, and loops in the nesting once the merges are done.

## Output: `out/report.md`

A short report: what you found, each merge and removal with the reason, and what you were unsure about and left alone.
