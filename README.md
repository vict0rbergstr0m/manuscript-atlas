# Manuscript Atlas

A local Next.js notebook for chapters, scenes, characters, and revision notes. The app repository and vault data live in separate folders.

## Run locally

Requires Node.js 20.9 or later and npm. On first launch the app opens the bundled demo. Use **Open manuscript** to start a new project or browse for an existing master JSON.

From the app directory:

```sh
npm ci
npm run dev
```

Open [the notebook](http://127.0.0.1:3000). For a production build, run `npm run build` and `npm start`.

## Run with Docker

```sh
docker build -t manuscript-atlas .
docker run -d --name manuscript-atlas -p 127.0.0.1:3000:3000 \
  -v manuscript-atlas-state:/app/.local manuscript-atlas
```

Open [the notebook](http://127.0.0.1:3000) on the server. The named volume preserves the project registry and demo notes when the container is replaced. To use manuscript files, mount their folders into the container (for example, add `-v /path/on/server:/vault`) and use container paths such as `/vault` in the app. Mounted folders must be accessible to the container's `node` user (UID 1000); folders the app writes to must be writable.

The app has no authentication and is intended for local use: do not expose it directly to the internet or an untrusted network. For access from another computer, use an SSH tunnel to the server's `127.0.0.1:3000` and open the local end at `http://127.0.0.1:3000`. Some project operations require a localhost URL. The container has no desktop session, so Zenity file dialogs are unavailable: type folder paths instead, but opening an existing JSON through **Browse for JSON** is not supported. AI agents working outside the container need access to the mounted files and may need container paths translated to host paths.

## Open and update a manuscript

- Choose **Open manuscript → New project** to set up a book from its chapter folder (see below).
- Choose **Open manuscript → Browse for JSON** to open the desktop file explorer and select a master anywhere on this computer. The app remembers the selected path and reads the original file on refresh. The explorer uses Zenity in the Linux desktop session that runs the app.
- Opening a project leaves its vault files as they are. AI analysis is prepared on the **Updates** page (see below). Projects made by earlier versions may hold `Agent guide.md`, `Initial.md`, and `Update.md`; they are no longer used and you can delete them.
- Use **Saved projects** to reopen a project you initialized or selected earlier. The browser stores the project titles and local IDs. Atlas keeps the corresponding file paths in its local registry.
- Edit the master in the vault and refresh the browser (see below for upgraded projects, where your own changes belong in the author file). The master has a title and chapter, scene, and character arrays. Array order sets chapter and scene order. Keep record IDs stable when renaming or moving records. Scene POVs and cast members reference character IDs, and turning points reference scene IDs. Version 1 projects can set the optional chapter `wordCount` for the timeline; newer projects count words from the chapter files.
- Add or edit revision notes on chapter, scene, and character pages. A master named `book-two.json` has its own `book-two.notes.json` file in the same folder. It is created on the first save. Notes can be open, in progress, or resolved.
- If you use Obsidian Sync, enable **Sync all other types** for JSON. Edit notes on one device at a time because Obsidian Sync resolves conflicting JSON updates by keeping the last modified file. [Obsidian Sync settings](https://obsidian.md/help/sync/settings) · [Conflict behavior](https://obsidian.md/help/sync/troubleshoot)

Run `npm run check` to check types and `npm test` to run the tests.

The app keeps its project registry and demo notes in the ignored `.local` folder of the app directory. Set `ATLAS_STATE_DIR` to use another folder, for example a temporary one while testing.

## Set up a project

**Open manuscript → New project** asks for the following, with no AI involved. Folders can be typed as full paths or picked with **Browse…** (Zenity).

1. A title, and the folder to save in. The app creates **Manuscript Atlas** there.
2. The chapter folder. Only Markdown files directly in it are listed, so an `Archive` subfolder is skipped. Your manuscript files are only read.
3. The chapter list: order, include or exclude, merge several files into one chapter, rename. Repeated chapter numbers are flagged, and files without a number start unchecked.
4. Arc categories, each with a short description. Plot, Character, Relationships, and Thematic start ticked; World and Mystery are offered. Untick, rename, edit, or add your own. While Plot still has its default description, it stops mentioning factions or mysteries when World or Mystery is in use.
5. Optional guidance: premise, deliberate style choices, what the AI must not infer, watch words, and voice reference chapters.

The project opens at once with its chapters and their text. Genre, tense, and point of view are not asked for; the first AI run reads them from the book.

The same screen is **Project settings** afterwards (linked from the overview). Removing a category leaves its plots Uncategorized. **Suggested categories** adds any of the six defaults you do not have by name; nothing is added until you choose it. Choosing another chapter folder there also changes which folder the app may read; editing `chapterFolder` in the setup file by hand does not.

Project settings also shows which chapters changed since the analysis, which are new or not analyzed, and which have a missing file. The comparison uses the reader-visible text, so `%%comments%%`, front matter, and spacing do not count. An applied AI run records the text it read. Upgraded projects have no such record, so choose **Treat current text as analyzed** if the analysis matches your text. That is the one setting that writes to `manuscript.json`. If a file was renamed and its text is unchanged since the app last saw it, the app offers to use the new name.

## Keep your edits separate (new and upgraded projects)

A project made with an earlier layout shows **Upgrade project** on its overview. The upgrade page is a preview: it lists the chapters and their files, asks which file belongs to a chapter that names none, and lists files in the chapter folder that belong to no chapter. Nothing is written until you choose **Upgrade**. Commit or back up your vault first.

The upgrade also asks you to confirm the **chapter folder**. Check the path (or type or **Browse…** for another, then **Use this folder**) and tick the box that lets the app read it. The app records that folder in its own registry; a path in a vault file alone never grants access, and a folder outside the project is not even listed until you confirm it. Chapter files outside the confirmed folder are named, since they would show as missing. If you upgraded before this step existed and chapters read as missing, choose the folder again in **Project settings**.

The upgrade copies the master to `history/` and then keeps three files side by side. For a master named `manuscript.json`:

| File | Owner | Contents |
|---|---|---|
| `manuscript.setup.json` | you | title, chapter list in reading order, categories, guidance |
| `manuscript.author.json` | you | your edits, watch words, the map, place descriptions, character map overrides |
| `manuscript.json` | the app, when you apply an AI run | the analysis |

The app combines them when it loads the project, and your values win. Your edits, plot organization, map positions and settings, and place descriptions are saved to the author file (a new category is also added to the setup file); the app does not rewrite the master. A broken reference is listed under **Project data notes** on the overview instead of stopping the project from opening, and an edit whose record disappeared stays in the author file.

The upgrade can also protect glossary entries, plot tags, and place aliases as your own, because an older master does not record who wrote them. AI runs need the upgraded layout. Change the chapter list and categories in **Project settings**. To undo an upgrade, copy the backup over the master and delete the two new files.

The bundled demo stays in the single-file layout.

## AI runs

The app calls no AI. You give a prompt to an agent that can read and write files on this computer, then review what it wrote. Open **Updates**:

1. **Prepare** a run. The first one covers every chapter. An update covers new and changed chapters; it is also offered when your categories changed, even if no text did. **Prepare full analysis** reads everything again.
2. **Copy the prompt** and give it to your agent. The agent reads copies of the chapters, writes only into the run's `out/` folder, and checks itself with `npm run --silent atlas -- validate "<run folder>"`. On a server, see "Runs with a server" below.
3. **Review**. The page runs the same checks and shows the agent's report, the added, changed, and retired records, and where the AI now differs from your edits. Your value is kept unless you choose the AI's.
4. **Apply**. The master is first copied to `history/`. The app records the text the run was prepared from, so anything you wrote meanwhile still shows as changed. **Backups** on the same page restores an earlier analysis (your own files are left as they are).

Apply is blocked while there are problems: wrong shape, unknown references, a record dropped without being retired, a category you did not define, a quote that is not in the text, or a changed master, run input, or chapter copy. If you edited your own settings or notes while the agent worked, you can confirm that and apply.

Each run is a folder beside the master, `runs/<date_time>-<kind>/`:

| Content | Written by | |
|---|---|---|
| `request.json`, `context.json`, `prompt.md`, guides | app | what the run covers and what the app knew |
| `chapters/<name> (<date_time>).txt` | app | the chapter files exactly as they were, comments included; kept for history and diffs |
| `text/<name> (<date_time>).txt` | app | the same without front matter and `%%comments%%`; what the agent reads and quotes are checked against |
| `diffs/` | app | what changed in each updated chapter |
| `out/` | agent | `chapters/<id>.json`, `book.json`, `report.md`; prose, continuity, and plot logic runs write `findings.json` and `report.md` |

A chapter whose text did not change is not copied again; the run points to the earlier copy. The app never deletes copies. **See what changed** on Updates compares a chapter's text now with the copy behind its analysis, or any two copies, by paragraph and word. The instructions agents follow are in [docs/agent](docs/agent).

### Runs with a server

With the app on a server (`ATLAS_STORAGE=s3`), the agent still runs on your computer, on your synced copy of the book:
1. In the app, **Prepare** a run. The run page shows its folder, for example `Manuscript Atlas/runs/2026-03-07_1405-update`, in your book folder. remotely-save brings it down; that can take a few minutes.
2. On your computer, in the Manuscript Atlas app folder, find the folder with `npm run --silent atlas -- run-path <run id>`. The run page offers `cd "$(npm run --silent atlas -- run-path <run id>)"`, or a plain `cd` to the full path if the server has `ATLAS_LOCAL_ROOT` set. The book folder is found from `--root "<folder>"`, `ATLAS_LOCAL_ROOT`, `.local/agent-target.json` (`"root"`, or the folder above the one holding its `"master"`).
3. Give the agent the prompt from the run page. It writes `out/` on your computer and checks it with `validate`, which takes the same path as the prompt (`Manuscript Atlas/runs/<id>`).
4. remotely-save sends `out/` up. The run page shows which stage the output is at: **Waiting for the agent** (nothing in `out/`), **Output incomplete** (it lists the missing files; they arrive one by one, so refresh after a minute), or **Ready to review**, where the app checks everything and shows problems or the Apply button. The agent creates `out/chapters/` itself; an empty folder never syncs.
5. **Apply** as usual. It is refused if the project changed since the page loaded. The backup in `history/` is an ordinary folder, so it syncs to your computer too.

Coaching, voice checks, and verdicts on the statistics are runs of the same kind; see **AI opinions on your prose** below.

Genre, tense, and point of view appear under the title. They are the AI's reading until you change them there.

## Edit the analysis

In a new or upgraded project, every text the AI wrote can be changed where you read it. The forms stay closed until you open them.

| What | Where to edit |
|---|---|
| Character title, name, sheet, aliases, turning points | the character's page |
| Chapter summary, tension and pace (score and reason), main setting, places mentioned | the chapter's page |
| Scene title, point of view, cast, time, place, goal, change, observation, excerpt | the scene's page |
| Plotline title, category, characters, beats; connection summaries | the plotline's page (**All plotlines** above the timeline) |
| Glossary entries | the entry's page |
| Location name, aliases, description | the location's page |
| Genre, tense, point of view, act titles | **Edit book facts** on the overview |
| Scene purpose, conflict, outcome, hooks, story day or period, time of day, story order and time note | the scene's page |
| Setups and payoffs, facts and who knows them, objects | the **Story** page |

- Only the fields you change become yours, marked **Edited by you**. Each shows what it was before, with **Revert**. Typing the AI's value back does the same.
- When a later run says something else, the page shows **The AI now suggests…** with **Keep mine** and **Use AI's** (the run review asks the same before applying).
- **Add** characters, locations, glossary terms, and plotlines from their list pages, and setups, facts, and objects on the Story page. Your records have IDs starting `a-`; the AI may refer to them but not redefine them. A location needs no map pin; place one later in the map editor.
- **Remove** hides a record; **Merge** shows two characters, locations, or terms as one, and keeps every name leading to it. Both survive later runs and can be undone. Renaming or merging a location keeps its description.
- **Your changes** (linked from the overview) lists suggestions waiting for you, edits whose record the AI retired (move them to another record or discard them), and what you added, removed, or merged.

Everything is saved in `manuscript.author.json`; the analysis is not rewritten. Revision notes of a removed or merged character stay in the notes file and return when you restore it. The demo and version 1 projects are read-only for these edits.

## Story page and story bible

**Story** shows, from the analysis and your edits, one tab at a time. A link such as `/story#knowledge`, or one to a single setup, fact, or object, opens the right tab and item.

| Tab | What it shows | Comes from |
|---|---|---|
| Timeline | a chart of chapters (across, in reading order) against story time (up): one row per story day, labelled breaks where days are skipped, and backstory periods below under **Before the story**; scenes that go back are marked. Hover, focus, or tap a dot for its scene and click to open it. Below, one row per chapter with its days or periods, expandable to its scenes, in reading or story order | analysis run |
| Setups | one bar per setup across the chapters, from setup to payoff; open ones first and striped, abandoned ones marked. Open a row for the text, scenes, and editing | analysis run |
| Knowledge | facts against the reader and each character involved, with the chapter where it is learned; hover for how, open a row for scenes and editing. Filter by character and "through chapter" | analysis run |
| Objects | each object across the chapters, with who holds it or its state; "through chapter" applies here too | analysis run |
| Characters | one grid of who is on the page in which chapter, with the gaps; sort by longest gap or appearances | scene casts, no new data needed |
| Problems | **Contradictions** (pairs of passages that disagree) and **Plot logic** (questions a sceptical reader would ask), with the number still open | continuity and plot logic runs |

Scenes also have a purpose, conflict, outcome, and opening and closing hook, shown and edited on the scene's page. Setups, facts, and objects are edited, added, and removed on the Story page; your changes win over later runs like any other edit.

**Story days and periods.** Each scene has a story day (Day 1 is the first scene of the main story; earlier days are 0, −1, and so on) or, for backstory, a named period such as “The king’s childhood”, and optionally a time of day and “about”. Story order places scenes within a day, and the story time note is kept as free text. The app never reads days out of that note: scenes without a day or period are shown by story order alone, with a note saying so.

- On a scene's page, edit these like any other field (a day replaces a period and the other way round).
- **Move Day 1 here** renumbers the whole timeline from that scene.
- **Change gap** sets how many days after the scene before it a scene happens; it and all later scenes move. If Day 1 is on or after that scene, Day 1 stays put and the earlier scenes move instead.
- Under the timeline you can rename and reorder periods (by default they follow story order), and undo your Day 1 and gaps.

These are saved in your author file as intentions, not as numbers copied onto scenes: which scene is Day 1, and “this scene is N days after that one”. So scenes a later run adds or renumbers follow them, a run that now counts the same gap does not add it twice, and a new scene the AI puts inside a gap does not use it up. Days you typed on single scenes stay yours and are moved along when you move Day 1 or a gap. If the AI renames a period, your new name no longer applies to it.

**Adding these to a book analyzed earlier.** Older masters stay valid. A normal update only reads changed chapters. On **Updates**, tick **Also add story details to unchanged chapters** (or **Add story details** when nothing changed) to have those chapters read again. This costs about as much as a full analysis. The check then requires a purpose, a story order, and a story day or period for every scene of those chapters. It also refuses a scene with both, and days that do not follow the story order.

**Continuity run.** Prepare it under **Story → Problems → Contradictions**. It needs an upgraded or new project. Every readable chapter is copied; you choose which ones to look for trouble in. Each note must quote both passages exactly. Notes are reviewed, applied, dismissed, backed up, and restored like the prose notes, and are marked **Text changed** when either passage is gone. A rerun replaces earlier continuity notes on the same chapters.

**Plot logic run.** Prepare it under **Story → Problems → Plot logic**, for holes that are not two passages clashing: an obvious solution nobody tries, a decision without a believable motive, a rule, power, or object forgotten when it would help, something important without a cause, or a question raised and dropped. It needs an upgraded or new project but no analysis. The AI reads every readable chapter, so that a later answer counts; the chapters you tick are the ones whose questions it reports. Each note, marked **AI opinion**, quotes the passage that raises the question and says what the book would need to answer it. There are no rewrites.

For a series, say what is paid off later: for every run in the guidance in **Project settings**, or for one run in its **Note for this run** (kept only with that run). Setups you list as open are sent too. Dismissing, restoring, **Text changed**, backups, and reruns work as for continuity; the two kinds never replace each other's notes.

**Bible** gathers chapters (with their story days or periods), characters, places, glossary, plotlines, objects, knowledge, and setups into one page with a contents list, links to each record, and Markdown you can copy or download. The page and the Markdown are filtered by the same code. Choose **Through chapter** to leave later events out; each character's goal, pressure, and latest state are then left out too, since they describe the whole book. Names, aliases, roles, and descriptions are shown as written, so check them before sharing with someone who must not be spoiled.

## Lists

The **Plotlines**, **Characters**, **Locations**, and **Glossary** lists search as you type and can be sorted; the choice is kept in the address, so a reload or a link keeps it. Plotlines show each plot's beats along the chapters, with crossovers, merges, and plots still open, and filter by category. Characters and locations show a strip of the chapters they are in (for locations, mentions are lighter).

## Character pages and titles

A character's page shows the sheet side by side, counts (scenes, point-of-view scenes, chapters, plotlines, facts known, objects held), a strip of the chapters they are in with point of view marked (the scene list folds open under it), turning points, and revision notes.

A character may have a **title** kept apart from the name: “Sir” and “Davos”. Where a full label is natural, the app writes both, and the **Characters** list can be filtered by title. Characters saved before titles existed are split when they are read (no file is rewritten), using common ranks and honorifics and the titles in your glossary, and only when a real name remains: “The King”, “Tobi's father”, and “The head nurse” stay whole. Correct either field on the character's page; your value wins, and a title you clear stays cleared.

Every character has a **colour**, picked automatically and used in the character graph, the character list and sheet, the map, and the absences grid, always beside a name or initials. Under **Colour and portrait** on the sheet you can choose another (or go back to the automatic one) and add a PNG, JPEG, or WebP portrait up to 5 MB. Both are saved in your author file, survive AI updates and merges, and are never sent to the AI. The portrait is copied beside the project under a name the app chooses; removing or replacing it leaves the file in the folder. With more than twelve characters colours repeat. The demo and version 1 projects show automatic colours only.

## Read chapter text

**Read** in the header opens the chapter you were last in, at the place where you stopped (the first chapter if there is none). The browser remembers this for each project. Previous and next chapter links are above and below the text. **Hide analysis** on a chapter leaves only the text and those links: no summary, scores, scene list, notes, comments, or name links. The choice is remembered.

Set a chapter’s optional `sourcePath` to the path to its Markdown file relative to the master JSON. New projects take chapter files from the setup file and read only the chapter folder chosen in the app. For older projects, confirm an outside chapter folder in the project settings before Atlas reads or lists it. Open any chapter in the Atlas to read the text and move to the previous or next chapter.

The reader is set like a book: indented paragraphs with no gap between them (not after a heading or scene break), and scene breaks as a centered `***`. A line holding only `\*`, `\*\*\*`, `* * *`, `***`, `___`, or `---` after a blank line is a scene break. A line ending a sentence, or an indented line, starts a new paragraph; short lines and quoted letters or poems keep their line breaks. A tab or four spaces at the start of a line is an ordinary paragraph, not code. None of this changes your files.

Your `%%comments%%` show beside the text, level with a numbered mark where you wrote them (on narrow screens, tap the mark). Fold single notes, or **Hide comments** for all; the browser remembers that. **Prose → Your comments** counts them per chapter and lists them all. Comments are not part of the word count, change detection, or statistics, and agents are told to skip them.

Use an ordered `sourcePaths` array for a chapter with several files, including a separate prelude. The reader and character network treat those files as one chapter. Add in-world terms under `glossary` in the master JSON. Their first eligible occurrence in a chapter opens a short definition and links to the full entry.

The reader links the first unambiguous exact mention of each character or place. Give characters optional `aliases` arrays. A character’s first name (“Ada” for “Ada Vell”, “Rolf” for “Sir Rolf”) also counts without being listed, when only that character could mean it. So do “Title Name”, “Title First”, and “Title Surname” for a character with a title. A title alone, descriptions such as “The burned man”, and possessive names never do. This applies to chapter links, the character network, and the prose statistics, and is not written to any file. For places, use the optional top-level `placeAliases` object keyed by canonical name. Place pages draw from mapped locations and the location labels on scenes.

## Prose statistics

The **Prose** page counts things in your chapter text on this computer. No AI is involved and there is no overall score. It works as soon as a project has chapter files, before any analysis.

- **Whole book:** words, sentence length and variety, dialogue share, reading grade, US or UK spelling, a table of every chapter against the book median, a pacing strip per chapter, repeated phrases, words a chapter leans on, and consistency (spelling, hyphenation, capitals, names that may be misspelled).
- **One chapter:** adverbs, passive voice, filler and filter words, echoes, your watch words, sticky sentences, very long sentences, dialogue tags and sensory words. Choose one to see the sentences with the match highlighted.
- Rates are per 1,000 words (sticky sentences are a share of sentences). Filler, filter and echo checks skip dialogue. Character names, glossary terms, places and words that are only ever capitalised are not flagged as echoes.
- **Estimates:** passive voice, dialogue and dialogue tags are found by pattern, and the Flesch reading scores count syllables approximately. Word lists are English only.
- **Watch words** are the ones from project setup; you can add and remove them on the Prose pages too. **Ignore** stops a word or phrase being flagged. Both are saved in `manuscript.author.json`. The demo and version 1 projects show the statistics but cannot save word lists.

### Sentence construction

For when sentences feel as if they are all built the same way. On the Prose page and on each chapter's page:

- **How sentences open:** pronoun, name, article or possessive ("The door", "His hand"), and/but/then, place or time phrase, as/when/if clause, -ing phrase, adverb, other. Shown as one bar per chapter beside the book median.
- **Runs:** four or more sentences in a row that open with the subject (pronoun, name, or the/a/his…), shown in context with the openings highlighted. Dialogue and scene breaks end a run.
- The share of sentences that repeat the previous first word, add a ", -ing" clause, join with ", and" or ", but", or have no pause inside; and the split of short (7 words or fewer), medium (8–20) and long (21 or more).

Only narration is counted (sentences that do not open inside quotes). Opening with the subject is normal English; long unbroken runs are what to watch. There is no score. Names come from your character list and aliases, or, without an analysis, from words the text keeps capitalising mid-sentence. These are **estimates**: there is no grammar parser, and a subject without an article or name ("Rain fell") counts as other.

Results are cached in memory by the chapter text, so only edited chapters are parsed again. Spelling is not checked against a dictionary, and there is no grammar check.

## AI opinions on your prose

**Prose → Ask an AI about your prose** prepares three kinds of run, used like the other AI runs (copy the prompt, review, apply). They need an upgraded or new project, but no analysis, except that speech is judged by character only once there is a character list.

| Run | You choose | The AI says |
|---|---|---|
| Coaching | chapters, or one pasted passage that the app finds in your text | where it tells instead of shows, dialogue is flat, or sentences are muddy, monotonous or built alike |
| Voice | chapters; your reference chapters come from Project settings | where the narration drifts from your voice, or a character stops sounding like themselves |
| Verdicts | chapters and kinds of flag (runs, echoes, adverbs…) | **problem**, **looks intentional** or **unsure** for each flagged sentence |

- A verdict run takes at most 120 flagged sentences, spread over your choices. The form shows the count first, and by default leaves out sentences that already have a verdict, so running again covers the next ones.
- Notes show on the Prose page and on each chapter's page, in their paragraph, always marked **AI opinion**. Verdicts also appear beside the sentences behind each statistic.
- A rewrite can only be copied. The app never edits your manuscript.
- Your guidance (deliberate style choices, what not to infer) goes with every run. **Dismiss** hides a note and tells later runs not to raise it; **Restore** brings it back.
- A note whose quoted words are gone is marked **Text changed**.
- Applying a run replaces earlier notes of the same kind on the same chapters (for verdicts, the same sentences and those no longer there); other notes and dismissed ones stay. They are saved in `manuscript.findings.json`, backed up to `history/` first, and restorable from **Updates**.

## Compare with other authors

Under the whole-book figures, **Beside other authors** shows your length, sentence length and variety, paragraph length, dialogue share, reading grade, adverbs, passive voice, filler and filter words, sticky sentences, and the sentence construction figures next to eight published books, oldest author first. Each has its genre, year, the author's birth year, age today or at death, and age at publication. Choose which to show; the browser remembers. Nothing is ranked or scored.

The numbers are estimates made by the same counting as for your book (ignored and watch words play no part). Here names are guessed from capitals in every book, yours too. Books you added before sentence construction was measured show "not measured"; add them again to fill it in. One book is not an author's whole style, and the word lists are modern English.

| Author | Book | Text measured |
|---|---|---|
| Austen, Dickens, Woolf, Hemingway, Shelley (1831 revision), Dostoevsky (translated by Constance Garnett) | see the page | Project Gutenberg |
| Cory Doctorow | *Little Brother* | craphound.com |
| Brandon Sanderson | *Warbreaker* | brandonsanderson.com (PDF of the first hardcover) |

The repository holds only the numbers and details, in `lib/prose/reference-authors.json`, never book text. To remeasure, put the books in `reference-books/` under the file names in `lib/prose/reference-books.json` (which records each one's official source, licence note and SHA-256) and run:

```sh
npm run measure -- --all          # add --write to store the numbers, --check to see where each text starts and ends
```

It names any file that is missing and warns when a file is not the one recorded. Nothing is downloaded by the app or the command. `reference-books/` is ignored by git and must stay so: the licences differ, and *The Sun Also Rises* is still in copyright in the EU. The Warbreaker PDF needs `pdftotext` (Poppler). The recorded preparation cuts licences, front and back matter and notes. One file can also be measured with `npm run measure -- <file> --id <author id>`; for the PDF, first run `pdftotext -layout book.pdf book.pages`.

**Add a book you own** takes a `.epub`, `.txt` or `.md` file of up to 30 MB, with the title, author and years you type. It is measured on this computer and only the numbers and details are saved, in `comparisons.json` in the app's state folder; **Remove** is under **Choose authors**. DRM-protected ebooks cannot be read.

## Try the bundled demo

Choose **Open manuscript → Show demo** to explore *The Lantern Archive*. Its six chapters show two titled acts, three plotlines, crossovers, a merge, an open plot, POV changes, character turning points, story order with one step back in time, setups, knowledge, and objects, and notes in all three statuses. The [example manuscript](examples/lantern-archive.json) and [starter notes](examples/lantern-archive.notes.json) are versioned with the app.

The first note save creates `.local/lantern-archive.notes.json` (under `ATLAS_STATE_DIR` when set). Further demo edits stay in that ignored file. To reset the demo notes, remove the local copy. Vault manuscripts use their own companion note files.

## Divide the timeline into acts

Add an optional `acts` array to the master JSON. Each act spans its first and last chapters in manuscript order, including both endpoints. Choose chapter IDs from `chapters`. Leave gaps for a prologue, interlude, or epilogue.

```json
{
  "acts": [
    {
      "id": "missing-register",
      "title": "The Missing Register",
      "startChapterId": "low-water",
      "endChapterId": "north-light"
    }
  ]
}
```

## Track plotlines

Master JSON files also work with chapters alone. To add tracks, keep the main plot first in `plotlines` and give each plot one beat per scene it advances. Beat kinds are `start`, `development`, `turn`, and `resolution`. The app uses chapter and scene order to place beats.

Use **Organize plots** on the timeline to assign a plotline a category and tag its characters. Categories collapse independently. Filtering by multiple characters shows tracks tagged with every selected character. These settings are stored as optional `category` and `characterIds` fields on each plotline.

Add a `crossover` to connect plots at a shared scene, or a `merge` when one plot becomes part of another. Give each participating plot a beat at that scene. Keep merged plots and resolved plots in the data so the full timeline remains visible.

```json
{
  "plotlines": [
    {
      "id": "investigation",
      "title": "Harbor investigation",
      "beats": [
        { "sceneId": "the-empty-drawer", "kind": "start", "summary": "Mara finds the register missing." },
        { "sceneId": "pilots-witness", "kind": "turn", "summary": "A pilot supplies another ledger." },
        { "sceneId": "dawn-signal", "kind": "development", "summary": "Ivo's testimony supports the ledger." }
      ]
    },
    {
      "id": "ivo-debt",
      "title": "Ivo’s debt",
      "beats": [
        { "sceneId": "the-hidden-entry", "kind": "start", "summary": "Mara notices Ivo's debt." },
        { "sceneId": "pilots-witness", "kind": "development", "summary": "The pilot asks about the debt." },
        { "sceneId": "dawn-signal", "kind": "turn", "summary": "Ivo agrees to testify." }
      ]
    }
  ],
  "plotConnections": [
    {
      "kind": "crossover",
      "sceneId": "pilots-witness",
      "plotIds": ["investigation", "ivo-debt"],
      "summary": "Ivo's debt leads Mara to a witness."
    },
    {
      "kind": "merge",
      "sceneId": "dawn-signal",
      "sourcePlotId": "ivo-debt",
      "targetPlotId": "investigation",
      "summary": "Ivo's testimony becomes evidence in the investigation."
    }
  ]
}
```

Use scene IDs defined in the same manuscript.

## Map characters by chapter

The overview shows the timeline, then the map, then the character network, and all three follow the same chapter. The bundled demo shows known, last-known, unplaced, and deliberately hidden characters.

The map is drawn for you. Give each location a type (sea, forest, city, inn and so on), place it, and the atlas generates coasts, rivers, roads, walls and icons from those inputs alone. The map settings and each location's type, parent, position, reach and removal state are saved; the drawing is never stored. An old `map.image` is ignored.

Cities grow over existing land in full, uneven footprints, following coasts and avoiding steep slopes. Settlements never raise land, change elevation or cut port inlets. A marker placed in water stays where you put it and builds on nearby land only; if none is close enough, a warning explains why no city forms. Placed centres and locations inside the city stay fixed.

Select a city, town, port or village to set **Population** and **Density** (people/km²). Their built-up area is population divided by density, so changing the map's kilometre scale no longer makes a settlement physically larger or smaller. The density slider has illustrative references from scattered villages to compact walled cities. Population ranges from 50 to 1,000,000 and density from 250 to 50,000 people/km². Extra settlement blobs guide the shape within the same total area; they no longer add unlimited area, and legacy settlement Reach is ignored. If there is not enough connected dry ground within reach, the card and rules log show the shortfall rather than changing the terrain or squeezing in more people. Detailed city maps fit the actual footprint and keep the scale bar accurate. The view stays steady while settings change; **Reset map** fits the updated footprint again.

**Estimated population** is stored on the location and shown on its page. Initial and Update analysis can propose a rounded estimate from the manuscript, through the normal review/apply workflow. Editing population on the location page or map protects your value from later analysis; **Use population estimate and default density** restores the available AI estimate and type-default density. Until a population is estimated, the map explicitly uses presets: village 500 people at 1,000/km², town 5,000 at 5,000/km², city 30,000 at 10,000/km², port 10,000 at 7,500/km². Existing settlements recalculate with these defaults where no values are stored; opening a map does not write them into the project. These are editor defaults, not historical assertions. Castles retain their existing sizing.

To create islands or extend a coastline, drag **Land** from **Unnamed features** onto the map. Select it to adjust **Reach**, move it, or **Add blob** to shape connected land. Land raises low ground through the sea without adding mountains; lakes can still carve water into it. Removing the land feature restores the underlying terrain.

Open your master JSON, and under **Map** the **Locations** list shows every location, nested like the Locations page, as placed, auto-placed or not placed. A location with no type shows **Needs a type** with a picker, and cannot be placed until it has one. Drag a location onto the map to place it, or drag a marker already on the map to move it. A location inside another stays inside it, and dropping a district, inn or temple with no parent near a city or town makes it part of that city or town. For terrain, select it and set its **Reach**. **Map settings** holds the width in kilometres (400 by default) and **New terrain noise**; **What the rules did** explains the result and warns about problems. **New location** adds a location with a type and a parent. Setting types and adding locations need an upgraded project. On a touch screen, swiping up or down over the map scrolls the page until you zoom in.

Select map items with Shift-click or a selection box. **Remove from map** or Delete removes the selection after confirmation; a location remains in the list and can be dragged back onto the map. Removed locations are not automatically placed again.

Select a settlement or building and switch off **Automatic roads** to leave it out of generated world-map connections. Existing maps keep automatic connections by default. Manual roads remain available, and passing roads are not blocked: this is not an exclusion zone.

Drag **Crossroads** from **Unnamed features** onto dry ground to guide routes through a preferred junction. Move or remove it like any other feature; you can also name it with **Make it a location**, or connect it manually using Road. Routes prefer a junction when its terrain cost is no more than 35% above the ordinary route. Crossroads do not force connections, create land, or permit roads across open water. Unused or water-placed junctions are explained in **What the rules did**. These are road junctions, not designated bridges or fords.

The map toolbar's **Icon size** slider scales place symbols from 25% to 200% in both world and city views. It starts at 100% and is remembered on this browser across maps. Symbols follow the same gentle zoom growth as text rather than growing linearly: doubling zoom grows an icon by only about 11%. The slider does not change settlement footprints, terrain graphics, label sizes, character portraits or distances. Larger symbols also get larger selection rings and click targets; smaller symbols keep the usual minimum click target.

In **Road** mode, choose two placed points connected by land. Roads cannot end at a sea or lake, or cross disconnected water. If the terrain changes later, an existing road may become unroutable and the rules panel will warn you.

Saved locations live in `map.locations` with an `id`, `name`, `x` and `y` percentages measured from the top left, and optional `type`, `parentId` and `reach` (terrain radius in percent of the width). `map.seed` and `map.widthKm` hold the settings. Placing a known location also links matching scenes that have no pin assigned. The map currently shows every typed location, whatever the chapter.

## Login

The app has no login on your own computer. On a server, set `ATLAS_PASSWORD_HASH` to turn it on; every page and route then needs a signed-in session (30 days, kept in an HttpOnly cookie).

Make the hash with the password typed without echo, or piped in. It is never read from an argument:

```
npm run --silent atlas -- hash-password
```

In Coolify, set these as secrets:
- `ATLAS_PASSWORD_HASH`: the line the command prints, `scrypt$...`. Mark it **Literal** so Coolify does not treat the `$` signs as variables.
- `ATLAS_SESSION_SECRET`: at least 32 random characters, for example `openssl rand -base64 48`. Changing it signs everyone out.

With a hash but no good secret, the app refuses every request. Wrong passwords are limited to 5 per 15 minutes for each address and 50 per hour overall, kept in memory, so a restart clears them. The site also asks search engines to stay away.


## Storage on R2

By default the app reads and writes files on your own disk. To keep a book in a Cloudflare R2 (or other S3-compatible) bucket, set these, as secrets in Coolify:
- `ATLAS_STORAGE=s3`
- `S3_ENDPOINT`: `https://<account>.r2.cloudflarestorage.com`
- `S3_BUCKET`: the bucket name.
- `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`: an R2 token for that bucket, with read and write.
- `S3_REGION`: optional, `auto` by default.
- `ATLAS_ROOT`: the book folder's path inside the bucket, for example `Reverence book`. Empty means the bucket's top.

A missing setting stops the app at its first file access with an error that names the variable. Keep the bucket private. In remotely-save, turn **encryption off**: the app cannot read encrypted files.

In this mode the app's paths are relative to `ATLAS_ROOT`: the master is `/Manuscript Atlas/manuscript.json`, which is the object `<ATLAS_ROOT>/Manuscript Atlas/manuscript.json`. Edits use the ETag, so a file changed meanwhile gives the usual "files changed, refresh" message. Reads are cached for 2 seconds and by ETag after that, within 50 MB. The project registry, comparisons and demo notes live in the bucket under `<ATLAS_ROOT>/.atlas-state/` (`ATLAS_STATE_DIR` is ignored), a dot folder remotely-save does not sync. **Open manuscript** lists the projects found under `ATLAS_ROOT` (up to four folders deep) with one Open button each; if there is exactly one and none is selected, it opens by itself. New projects choose their folders from a list instead of a file dialog. Empty folders are hidden `.keep` objects that remotely-save does not sync, so each run folder gets a visible `out/README.md`. The update and run actions, project upgrade and book comparisons do not need 127.0.0.1 in this mode; the login protects them. `ATLAS_LOCAL_ROOT` is optional on the server: the book folder's path on your computer, used only to show a `cd` command on the run page.

To test against a real bucket, run `ATLAS_S3_SMOKE=1 npm test -- storage-s3.smoke` with the `S3_*` variables set. It works only under a random `atlas-smoke/` prefix and removes it.
