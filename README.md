# Manuscript Atlas

A local Next.js notebook for chapters, scenes, characters, and revision notes. The app repository and vault data live in separate folders.

## Run locally

Requires Node.js 20.9 or later and npm. The app opens the bundled demo when no vault is configured. To open vault manuscripts, set `ATLAS_DATA_DIR` in an untracked `.env.local` file to the absolute path of your data folder. Quote the path if it contains spaces.

```dotenv
ATLAS_DATA_DIR="/path/to/Obsidian vault/Manuscript Atlas Data"
```

From the app directory:

```sh
npm ci
npm run dev
```

Open [the notebook](http://127.0.0.1:3000). For a production build, run `npm run build` and `npm start`.

## Open and update a manuscript

- Choose **Open manuscript → Initialize manuscript** to create a **Manuscript Atlas** subfolder with an empty master JSON and the **Initial** and **Update** prompts. Enter the project title, choose the source Markdown, and choose a parent folder. Atlas uses the `Chapters` folder next to the manuscript when available, or its parent folder. You can choose a separate chapter folder during setup. Copy the Initial prompt to an AI agent with local file access, then open the project and refresh after the agent fills it in.
- Choose **Open manuscript → Browse for JSON** to open the desktop file explorer and select a master anywhere on this computer. The app remembers the selected path and reads the original file on refresh. The explorer uses Zenity in the Linux desktop session that runs the app.
- When you open an initialized project in the Atlas, it refreshes the generated `Agent guide.md`, `Initial.md`, and `Update.md` from the current analysis instructions and keeps the project's source paths.
- Use the **Vault files** list as a shortcut to files in the configured data folder. The app opens `manuscript.json` from that folder on first use when available.
- Edit the master in the vault and refresh the browser. The master has a title and chapter, scene, and character arrays. Array order sets chapter and scene order. Keep record IDs stable when renaming or moving records. Scene POVs and cast members reference character IDs, and turning points reference scene IDs. Set the optional chapter `wordCount` when you have a count for the timeline.
- Add or edit revision notes on chapter, scene, and character pages. A master named `book-two.json` has its own `book-two.notes.json` file in the same folder. It is created on the first save. Notes can be open, in progress, or resolved.
- If you use Obsidian Sync, enable **Sync all other types** for JSON. Edit notes on one device at a time because Obsidian Sync resolves conflicting JSON updates by keeping the last modified file. [Obsidian Sync settings](https://obsidian.md/help/sync/settings) · [Conflict behavior](https://obsidian.md/help/sync/troubleshoot)

Run `npm run check` to check types.

## Ask an agent to fill the atlas

Start the agent in this repo and use the copy-ready **Initial** or **Update** prompt in the [manuscript agent guide](docs/manuscript-agent-guide.md). The repo’s `AGENTS.md` points the agent to the guide. Give the agent the source manuscript and destination JSON paths in the prompt, or put them in the ignored `.local/agent-target.json` for repeat runs.

## Read chapter text

Set a chapter’s optional `sourcePath` to the path to its Markdown file relative to the master JSON. To read chapters from a sibling folder, set `ATLAS_SOURCE_DIR` in `.env.local` to the absolute folder that contains both the master and the chapter files. Open any chapter in the atlas to read the text and move to the previous or next chapter.

Use an ordered `sourcePaths` array for a chapter with several files, including a separate prelude. The reader and character network treat those files as one chapter. Add in-world terms under `glossary` in the master JSON. Their first eligible occurrence in a chapter opens a short definition and links to the full entry.

The reader links the first unambiguous exact mention of each character or place. Give characters optional `aliases` arrays. For places, use the optional top-level `placeAliases` object keyed by canonical name. Place pages draw from mapped locations and the location labels on scenes.

## Try the bundled demo

Choose **Open manuscript → Show demo** to explore *The Lantern Archive*. Its six chapters show two titled acts, three plotlines, crossovers, a merge, an open plot, POV changes, character turning points, and notes in all three statuses. The [example manuscript](examples/lantern-archive.json) and [starter notes](examples/lantern-archive.notes.json) are versioned with the app.

The first note save creates `.local/lantern-archive.notes.json`. Further demo edits stay in that ignored file. To reset the demo notes, remove the local copy. Vault manuscripts use their own companion note files.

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

Switch between **Timeline** and **Map** to follow the same chapter in both views. The bundled demo shows known, last-known, unplaced, and deliberately hidden characters.

Open your master JSON, switch to **Map**, and use **Upload map** to pick a PNG, JPEG, or WebP. The atlas copies the image beside that master and updates its `map.image` reference. Image replacement keeps the previous file available. You can also set `map.image` directly to a filename beside the master. Labels drawn into a background image are visible at every chapter cutoff.

Use **Edit locations** to see a single list of placed and unplaced locations. Drag a location onto the map to place or move its pin. You can also select a place, click its position or enter coordinates, and choose **Save location**. Clicking a placed location centers it on the map. This list includes places from existing scene labels, even when no pins have been added.

Saved pins live in `map.locations` with an `id`, `name`, and `x` and `y` percentages measured from the top left. Placing a known location also links matching scenes that have no pin assigned. The reading map still shows only places established through the selected chapter.

Set a scene’s `locationId` to place its cast. A chapter’s optional `primaryLocationId` labels its main setting. Use the chapter’s `characterLocations` sparingly to override its scene evidence, keyed by character ID.

```json
{
  "mara": { "status": "at", "locationId": "harbor-office" },
  "ivo": { "status": "unknown" },
  "nell": { "status": "hidden" }
}
```

An `at` override confirms a new location. An `unknown` override keeps the last confirmed location visible in gray, when one exists. A `hidden` override omits the character for that chapter while keeping their location history.
