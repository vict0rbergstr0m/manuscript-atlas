# Filling Manuscript Atlas with an AI agent

Agents work from a run folder that the app prepares. The author opens **Updates** in the app, chooses **Prepare run** (the first, "Initial" run, or an "Update"), and gives you the prompt it shows. That prompt names the run folder, which holds the instructions, the inputs, and an `out/` folder for your results.

When the app runs on a server, the run folder reaches this computer through the sync (remotely-save), and the prompt names it by its path inside the book folder, like `Manuscript Atlas/runs/<id>`. Work on the local copy, not on the server's. In the Manuscript Atlas app folder, `npm run --silent atlas -- run-path "<that path>"` prints the full local path (the book folder comes from `ATLAS_LOCAL_ROOT`, a `root` in `.local/agent-target.json`, or `--root`), and `npm run --silent atlas -- validate "<that path>"` checks your output. If the folder or its files are missing, the sync has not finished; wait rather than recreate them. Create `out/chapters/` yourself, because an empty folder does not sync. What you write under `out/` syncs back up, and the author reviews it in the app.

If you were asked to fill or update a master and have no run folder, ask the author to prepare a run and paste its prompt. Do not edit the master, setup, author, or notes files yourself. A project in the older single-file layout has to be upgraded in the app first.

The instructions copied into each run are [common.md](agent/common.md) and [analysis.md](agent/analysis.md); prose runs get [prose.md](agent/prose.md) and continuity runs [continuity.md](agent/continuity.md).

Analysis runs (Initial and Update) also propose a place `type`, `parentId` and `conditions` (where it lies relative to other places) for locations the author has not typed, placed inside another or given conditions, from how the text describes them. A "places" run has no chapter changes and only this. See "Place types and parents" and "Place conditions" in analysis.md. Never add or rename locations for this; places that so far only appear as scene labels may be proposed for by their ID.
