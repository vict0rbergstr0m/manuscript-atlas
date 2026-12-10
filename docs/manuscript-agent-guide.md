# Fill Manuscript Atlas from a manuscript

Use **Open manuscript → Initialize manuscript** to create a project with an empty master and copy-ready prompts. Paste the Initial prompt into an AI agent with access to the project and source files. For an existing project, use its Update prompt. When working directly from the Atlas repository, [AGENTS.md](../AGENTS.md) points to this guide.

## Copy a prompt

**Initial**

> Read the agent guide and run the **Initial** workflow. Fill the empty master JSON at the supplied path, or create it if that path does not exist. Use the supplied manuscript as the source, including verified chapter files, glossary terms, and tension and pace estimates where supported. Check the chapter appearances in the Atlas and report the scope, uncertainties, and validation results.

**Update**

> Read the agent guide and run the **Update** workflow. Use the master's last update metadata and manuscript Git history, when available, to identify changes. Reconcile the master with the current reader-facing files. Preserve stable IDs, authored glossary and map data, and existing revision notes. Verify the affected chapter sources and appearances, record the completed update, and summarize what changed.

If you use these prompts directly, include the absolute paths to the manuscript, master JSON, and this guide. Include the chapter files folder if known. To limit an update, name the revised acts, chapters, or scenes in the prompt.

## Locate the source and destination

1. Use the exact paths in the user’s request first. Use `.local/agent-target.json` at the repo root for any missing path. It takes this form and is ignored by Git.

   ```json
   {
     "source": "/path/to/the/reader-facing/manuscript.md",
     "master": "/path/to/Manuscript Atlas Data/my-book.json"
   }
   ```

2. Confirm that the source is a readable file and the two paths refer to different files. **Initial** accepts a new master path or the empty template created by the Atlas. The template contains only a title and empty chapter, scene, and character arrays. Use **Update** for a populated master. Ask for any missing or ambiguous path.
3. Treat the specified manuscript as the sole source of story evidence. Use the supplied chapter files folder to locate and verify the corresponding Markdown, then store verified chapter paths relative to the master JSON. Treat the source files and any existing `<master-stem>.notes.json` as read-only. Keep the master in the location the user supplied.

## Initial workflow

1. Read the opening through the first substantial turning point. Use it to calibrate scene boundaries, excerpt length, and the level of plot detail. Continue through the requested scope unless the user requested a pilot checkpoint.
2. Read in manuscript order. Use marked scene breaks when present and flag consequential inferred boundaries. Record what the reader can see or reasonably infer at the end of each scene. Skip comments, annotations, editorial markup, and material outside the reader-facing draft. Flag ambiguous boundaries that affect a finding.
3. Create the chapter, scene, and character records first. Record verified Markdown files using `sourcePath` or ordered `sourcePaths`, relative to the master JSON. Attach a separate prelude to its chapter in reading order when the manuscript establishes that relationship. Then trace major decisions, consequences, changes in stakes, setups, payoffs, and open threads back to scene IDs. Add titled acts, plot connections, glossary entries, and map references where supported.
4. Calibrate tension and pace on the opening, then score each chapter in reading order using the rubric below. Record the update metadata described below and save the validated master to the supplied path. Report the scope you read, record counts, ambiguities, and the highest-impact revision findings supported by chapter or scene evidence.

## Update workflow

1. Read the existing master and check **Use Git to find changes** below. Use the requested scope when the user gives one. Otherwise, follow a usable Git comparison into the changed manuscript passages and their consequences, or compare the whole current manuscript against the master when a reliable comparison is unavailable. Preserve earlier first-read observations where the text still supports them. Record later explanations at the scenes where they become available.
2. Match records before changing them. Keep a chapter, scene, or character ID through a rename or move. Preserve `sourcePath` or the order of `sourcePaths` and correct paths when files move. Give genuine additions new IDs. Reconcile confirmed removals and update affected references, including glossary reveal chapters. If a split, merge, or rewrite makes a match ambiguous, report the IDs and ask before reassigning them.
3. Update the changed records and follow their consequences into affected plot beats, connections, act ranges, character turning points, map overrides, and chapter counts. Reassess tension and pace in edited chapters and any later chapters where the edits change how a setup or payoff reads. Preserve supported estimates elsewhere. Preserve hand-maintained settings such as map artwork, coordinates, and location overrides unless the user asks to change them or new evidence makes them inconsistent. Flag inconsistent hand-maintained data for review.
4. Keep companion revision notes read-only. If a removed record leaves a note without a valid target, identify the note and its old target in the summary so it can be reassigned deliberately. Record the update metadata in the validated master. Report the scope checked, any Git baseline and current commit you used, additions and removals, unresolved conflicts, and validation results.

## Use Git to find changes

1. Discover the Git repository from the manuscript source's directory. Run Git read-only in that repository. Use the actual manuscript and chapter files, including all parts of a multi-file chapter. Check which of those files Git tracks. Files outside that repository or outside Git's tracking need a direct comparison. Commit messages can help orient the review. Use the reader-facing text as evidence.
2. Read `lastUpdate.git` from the existing master. Use its hash as a baseline only when `fullCoverage` is true, `workingTreeDirty` is false, and `git merge-base --is-ancestor BASELINE HEAD` succeeds in the manuscript repository. Otherwise, use a direct comparison for the requested scope and note why. This includes first updates, rewritten history, and prior scoped or dirty snapshots.
3. Check both the commits and the current working tree. For example, use `git diff --name-status -M BASELINE HEAD` for committed changes, `git diff --name-status -M HEAD` for staged and unstaged changes together, and `git status --short --untracked-files=all` for additions or removals. Replace `BASELINE` with the verified hash. Match rename paths and changed manuscript files to stable chapter IDs. Read the changed passages and enough surrounding text to check their consequences. Inspect the working-tree text even when `HEAD` is the same as the previous hash. Missing or uncertain file coverage calls for a direct comparison.
4. Capture the source `HEAD` and relevant working-tree status before reviewing. Before saving, recheck the commit and the source files used if they may have changed during the review. Reconcile fresh changes before marking the review complete. Keep Git history and the working tree read-only.

## Record the update

After a successful Initial or Update pass, save an optional top-level `lastUpdate` object with the ISO 8601 date and time in `at` (prefer UTC). If the manuscript has a usable Git `HEAD`, add `git` with the full commit hash and message as read from that repository.

```json
{
  "lastUpdate": {
    "at": "2026-01-15T14:30:00Z",
    "git": {
      "hash": "0123456789abcdef0123456789abcdef01234567",
      "message": "Revise the harbor chapters",
      "workingTreeDirty": false,
      "fullCoverage": true
    }
  }
}
```

- Set `workingTreeDirty` to true if relevant source files had staged, unstaged, or untracked changes in the version reviewed.
- Set `fullCoverage` to true after reviewing the full manuscript or reconciling all relevant changes against a usable baseline. Set it to false after a scoped or incomplete pass, or if Git coverage of the source files is uncertain.
- Use `git log -1 --format=%H` and `git log -1 --format=%B` for the commit hash and full message. Omit `git` if no manuscript commit is available. If validation or saving fails, keep the previous update record.

## Fill the existing JSON shape

If the Atlas repository is available, consult its [bundled master](../examples/lantern-archive.json) as a worked example and check the [manuscript](../lib/manuscript.ts), [plotline](../lib/plotlines.ts), and [map](../lib/map-schema.ts) validation rules.

- **Master and chapters.** Set `title` and supply the `chapters`, `scenes`, and `characters` arrays. A chapter needs `id`, `title`, and a one-line `summary` of what changes. Keep chapters in reading order. Use `sourcePath` for one source or preserve the ordered `sourcePaths` array when a chapter includes a separate prelude or several files. Treat the files as one chapter when counting reader-facing words or reviewing pacing. Exclude structural headings and markup from word counts.
- **Glossary.** For important in-world terms, use optional `glossary` entries with `id`, `term`, and a short, manuscript-grounded `definition`. Add established spelling variants in `aliases` and use `details` for longer context. Set `visibleFromChapterId` when a definition depends on information revealed later. Preserve authored entries and stable IDs during updates.
- **Scenes.** Supply `id`, `chapterId`, `title`, `characterIds`, `goal`, `change`, and `readerNote`. Store scenes in reading order within their chapter. Use IDs of on-page participants for `characterIds`. Set `povId`, `time`, and `place` where supported. Add a short, exact `excerpt` for significant evidence. In `readerNote`, capture what the reader knows, expects, or wonders at the end of the scene. Mark inference and uncertainty directly.
- **Characters.** Supply `id`, `name`, `role`, `startingSituation`, `goal`, `pressure`, `latestState`, and `turningPoints`. Each turning point links a `sceneId` to a short `description`. Use an empty list if no turning point is established. Use empty strings for required descriptive fields when the source gives no reliable answer. Record established short names or handles in `aliases` with their manuscript spelling. The character network counts literal names and aliases directly from the chapter prose.
- **Acts.** An optional act has `id`, `title`, `startChapterId`, and `endChapterId`. Both ends are inclusive. Follow the manuscript’s titled divisions or the user’s explicit assignments. Leave interludes or other unassigned chapters outside the ranges.
- **Plotlines and connections.** Give each plotline an `id`, `title`, and scene-linked `beats` with a `kind` and `summary`. Optional `category` and `characterIds` organize the timeline. Preserve existing labels and character tags unless the update calls for changing them. A plot starts once, can develop or turn, and resolves only where the draft shows an ending. A crossover names the interacting `plotIds`. A merge names a `sourcePlotId` and a continuing `targetPlotId`. Both connections use a `sceneId` and a `summary`, and every participating plot needs a beat at that scene. Keep a merged or resolved plot’s earlier beats visible.
- **Map.** Use known `map.locations` IDs for scene `locationId` and chapter `primaryLocationId`. Assign a scene location only when it applies to the cast at that scene. Use chapter `characterLocations` sparingly for explicit end-of-chapter exceptions. `at` needs a confirmed `locationId`, `unknown` shows the last known place in gray, and `hidden` omits a character for that chapter. Keep coordinates within 0–100 and use locations supplied by the user or already present in the master. Record a text `place` where evidence exists and the location has no approved map pin.
- **Place descriptions.** Preserve existing `placeDetails` entries during updates. These notes are keyed by the Atlas place page ID, which is also available before a place has a pin. Each entry has a free-form, plain-text `description` that can describe the setting, events there, or its history. An optional `visibleFromChapterId` releases it in the reading view once that chapter and the place's first appearance have been reached. Omit the chapter for an author-only note.
- **Revision findings.** In the completion summary, prioritize findings that change a revision decision. Include the chapter or scene and a short supporting excerpt. If the user explicitly asks for Atlas notes, append new records to the companion JSON using the [starter notes](../examples/lantern-archive.notes.json) as a template. Each new note needs a fresh ID and revision token, a valid chapter, scene, or character target, and a status. Preserve existing notes and their statuses. Keep prose counts and patterns in the summary unless a specific finding belongs on a supported note target.

## What the Atlas derives

- **Chapter appearances.** The same panel appears in the timeline detail and below the chapter prose. It combines the scene cast and POVs, primary and scene locations (including unpinned settings), glossary matches across all chapter files, and plot threads with beats in the chapter. Populate the underlying records and let the Atlas build the lists.
- **Links in the prose.** Record established names and spelling variants in character and glossary `aliases` and in `placeAliases` keyed by place name. Use the spellings found in the manuscript. A glossary term’s first eligible prose match opens its definition preview. Chapter-context links honor its reveal cutoff.
- **Character network.** The Atlas matches literal character names and aliases in the chapter files. Each pair gets one count per chapter where both are named, including named mentions of absent characters. A multi-file chapter still contributes at most one count per pair. Keep the scene cast based on on-page participation.

## Estimate tension and pace

Each chapter may have a `readingExperience` object with independent `tension` and `pace` entries. Give each estimate an integer `score` from 1 to 5, a one-sentence `reason`, and optional supporting `sceneIds` from that chapter. Omit a metric if the text is unavailable or you have yet to review it.

| Score | Tension | Pace |
| --- | --- | --- |
| 1 | Little unresolved pressure or anticipation. | The text dwells on reflection, aftermath, or a situation that changes very little. |
| 3 | A clear unresolved question or meaningful stakes sustain some pressure. | Meaningful developments alternate with room to absorb them. |
| 5 | Urgent, consequential uncertainty dominates the chapter. | Consequential decisions, discoveries, or reversals follow in quick succession. |

Use 2 and 4 for intermediate judgments. Score the chapter as a whole based on what a first-time reader knows through its end. Consider how long pressure lasts, and explain an isolated peak or cliffhanger if it materially affects the estimate. For pace, weigh consequential changes and how long the prose dwells on them. A quiet chapter can have high tension and slow pace. Use the same anchors throughout the book and let the shape emerge from the text.

## Check the result

- Use strict JSON with stable, unique IDs. Verify every scene, POV, cast member, turning point, act endpoint, plot beat, connection, and map reference resolves. Check that act ranges are ordered and disjoint, and that source plotlines stop at their merge scenes.
- Validate a temporary candidate before replacing an existing master. At minimum, parse the JSON with `python3 -m json.tool "<candidate path>" > /dev/null` and check its references against the app schemas. Verify that chapter files resolve relative to the intended master folder and that glossary reveal IDs and score evidence link to the right chapters. When the app is available, check that a chapter's appearances agree in the timeline and reader, and spot-check any changed prelude order, glossary links, character sheets, plotlines, or map data. State which checks actually ran.
- Give the user the output path and a short list of changes and unresolved issues. When requested, include only short passages necessary to support the findings.
