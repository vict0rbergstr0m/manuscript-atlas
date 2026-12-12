# Hosting plan: Coolify, Cloudflare R2 and a login (2026-12-12)

The app now runs on Coolify at https://victorsreverence.duckdns.org. It used to read and write files on the laptop and pick projects with a desktop file dialog (zenity), so neither works there. These are the author's decisions:
- **Storage:** a private Cloudflare R2 bucket holds the vault's book folder, with the chapters and the `Manuscript Atlas/` project folder.
- **Laptop sync:** the remotely-save Obsidian plugin syncs the vault and the bucket both ways, on desktop and phone.
- **Login:** an app login protects everything.
- **AI runs:** Update runs stay on the laptop.

## How the pieces fit
```
Obsidian (laptop/phone) ──remotely-save──▶ R2 bucket ◀──S3 API── App on Coolify ◀── browser (signed in)
        ▲                                     │
        └──────── Claude Code runs agents on the synced run folders
```
- **Chapters** are written in Obsidian and reach the bucket through remotely-save. The app only reads them.
- **The Atlas project files** (`manuscript.json`, `.setup`, `.author`, `.findings`, `history/`, `runs/`, portraits, comments) are written mostly by the app, straight to R2, and remotely-save brings them down to the vault.
- **A run** is prepared in the app, so its run folder is created in the bucket. remotely-save pulls it to the laptop. Claude Code fills `out/` locally and validates it with the CLI. remotely-save pushes it up, and the author applies the run in the app.

## Setup the author does (no code)
1. **Bucket:** create the R2 bucket, for example `reverence`. Keep it private, with no public access and no r2.dev URL.
2. **API tokens:** create two R2 tokens, both scoped to that bucket only. One is for remotely-save (read and write) and one is for the app (read and write).
3. **remotely-save:** use S3 mode with the R2 endpoint `https://<account>.r2.cloudflarestorage.com`, region `auto`, and path-style on.
   - **Encryption must stay off.** The app cannot read encrypted files.
   - Sync on save and every few minutes.
   - Exclude `.obsidian/` if it isn't wanted.
4. **Coolify environment variables** (as secrets): `ATLAS_STORAGE=s3`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `ATLAS_ROOT` (the book folder's path inside the bucket), `ATLAS_PASSWORD_HASH`, and `ATLAS_SESSION_SECRET`.
5. **Port:** check that Coolify's port matches the app. The Dockerfile says `EXPOSE 3001`, but `next start` listens on 3000 unless `-p` or `PORT` is set.

## Phases
1. **Login first, before any real data goes to the bucket.**
   - A `/login` page checks one password against `ATLAS_PASSWORD_HASH` (scrypt) and sets a signed, HttpOnly, Secure, SameSite=Strict session cookie (30 days).
   - The Next 16 request proxy (read `node_modules/next/dist/docs/` for its current name and API) sends every route except `/login` and static assets to the login page when there is no session.
   - Login attempts are rate limited, and there is a sign-out link.
   - Edits keep the same-origin check.
   - With no `ATLAS_PASSWORD_HASH` set (local development) there is no login.
   - A small CLI command prints a hash for a chosen password.
2. **A storage layer with the same behaviour.** `lib/storage/` gets an interface used everywhere the app touches files today:
   - the interface is `read`, `write(path, contents, { expected })` (the conditional write behind revisions), `list(prefix)`, `remove`, and `exists`, plus binary read and write for portraits;
   - the code that moves onto it is `lib/vault.ts`, `atomic-json`, `project-files`, `chapter-source` (its folder-boundary checks become key-prefix checks), `runs`/`history`/backups, `comments`, findings, portraits, and the project registry;
   - its first implementation is the local file system, so every test still passes unchanged.
3. **The R2 implementation** (`@aws-sdk/client-s3`), selected with `ATLAS_STORAGE=s3`.
   - **Conditional writes:** `If-Match` on the object's ETag, or `If-None-Match: *` for new files, so two writers can't overwrite each other. A failed precondition becomes the app's existing "files changed, refresh" message.
   - **Reads:** a short in-memory cache keyed on the ETag. Lists are cached for a few seconds.
   - **Tests:** a fake S3 in tests, plus an opt-in smoke test against a real bucket.
   - **Built** (`lib/storage/s3.ts`, README "Storage on R2"):
     - Paths are virtual: `/Manuscript Atlas/manuscript.json` is the object `<ATLAS_ROOT>/Manuscript Atlas/manuscript.json`, so `ATLAS_ROOT` is the book folder and the app's master path is relative to it. `ATLAS_ROOT` may be empty.
     - Versions are ETags without quotes. A 412 or 409 on a write, or an `If-Match` on a missing file, becomes the app's "changed while saving".
     - Reads cache the bytes by key for 2 s with no request, then revalidate with `If-None-Match` (a 304 reuses them). Lists are cached 2 s. Own writes and removals clear both. The cache holds at most 50 MB. Someone else's change (remotely-save) can show up to 2 s late; edits are still guarded by the ETag.
     - `makeFolder` writes a hidden `.keep` object (`If-None-Match: *`); `list` hides it. remotely-save skips dot files, so in S3 mode `createRun` also writes a visible `out/README.md`, which the run check ignores (it only reads `out/book.json`, `out/report.md` and `out/chapters/*.json`). An empty `out/chapters/` is not synced, so the agent creates it.
     - The state folder stayed on the local disk in S3 mode until phase 4.
     - The client turns off the SDK's default checksums, which R2 rejects.
     - Backup listing reads `modified` from one recursive list instead of a stat per backup.
4. **Projects without file dialogs.**
   - On the server, "Open manuscript" lists the projects found under `ATLAS_ROOT` instead of opening zenity.
   - The registry and app state live in the bucket under `.atlas-state/`.
   - The local version keeps its dialogs.
   - **Built** (`lib/projects.ts`, README "Storage on R2"):
     - Discovery walks folders with one list each, down to four levels, skipping hidden folders (`.obsidian`, `.atlas-state`), `runs/`, `history/` and `node_modules/`. A project is a `<name>.setup.json` next to `<name>.json`, or a lone `manuscript.json` in a `Manuscript Atlas` folder (before layers). It shows the title and the setup file's chapter count; an unreadable master is left out. It is not cached beyond the storage's 2 s list cache.
     - In S3 mode the page shows that list with one Open button each, plus the demo. With no project selected (no cookie) and exactly one found, that one opens without asking; with none or several, the demo shows as before.
     - New projects use the same wizard. The browse buttons give way to a suggestion list of the folders discovery searches (chapter folder, and where to save). The setup actions no longer insist on 127.0.0.1 in S3 mode, since the login protects them.
     - `stateDirectory()` is the virtual folder `/.atlas-state` in S3 mode (`<ATLAS_ROOT>/.atlas-state/`: project registry, `comparisons.json`, demo notes). `ATLAS_STATE_DIR` is ignored there, and the path router in `files()` is gone. The dot folder keeps remotely-save from syncing it to the laptop; nothing there is needed on the laptop. Registry writes skip identical content and use `expected` versions.
     - Registry entries hold virtual paths, which stay valid across redeploys and a changed `ATLAS_ROOT`. A selected project that is gone, or a cookie the registry no longer knows, goes back to `/manuscripts` with a message and the list.
     - In S3 mode the whole book folder is the boundary for chapter files (`sourceRoots`), so projects made on the laptop open without a registry approval. Their rename-detection hashes start empty.
5. **Runs across the sync.**
   - The run prompt names the run folder by its path inside the book folder. A per-device setting, or the CLI, resolves it on the laptop, so the agent works on the local copy.
   - The run page says which stage the output is at, including when `out/` hasn't synced up yet.
   - The validate CLI keeps working on local folders.
   - The update/run actions, project upgrade, and prose-authors no longer need 127.0.0.1 in S3 mode.
   - **Built** (`lib/runs.ts`, `lib/local-run.ts`, `cli/atlas.ts`, `app/updates/`, README "Storage on R2"):
     - **Host check:** `hostAllowed()` in `lib/local-host.ts` is true in S3 mode and otherwise is `isLocalHost()`. The update actions, project upgrade (and its preview), prose-authors and project setup use it. The login and the same-origin check still protect them. The zenity buttons in upgrade are gone in S3 mode; the folder field suggests the bucket's folders in a datalist, as the setup wizard does (`listFolders`).
     - **Prompt paths:** in S3 mode `prompt.md` says `Manuscript Atlas/runs/<id>` (the virtual path without its leading slash, so relative to the book folder), says to find the full path with `run-path`, and gives `npm run --silent atlas -- validate "<that path>"` for the app folder instead of `npm --prefix <server dir>`. It also tells the agent to create `out/chapters/` (an empty folder doesn't sync). In fs mode the prompt is unchanged. The files inside the run (`request.json`) already used paths relative to the project folder.
     - **Per device:** `npm run --silent atlas -- run-path <run id | path in the book folder | full path> [--root <book folder>]` prints the local run folder, or exits 2 naming where it looked and saying the sync may not have arrived. `validate` finds a folder the same way. The book folder comes from `--root`, `ATLAS_LOCAL_ROOT`, a `root` in `.local/agent-target.json`, or the grandparent folder of its `master` (the book folder when the project is `<book>/Manuscript Atlas/<master>.json`). A bare run ID is looked for beside that `master` first. The run page shows `cd "<ATLAS_LOCAL_ROOT>/<path>"` only when the server has `ATLAS_LOCAL_ROOT` set (optional, display only); otherwise it shows the relative path and `cd "$(npm run --silent atlas -- run-path <id>)"`.
     - **Stages** (`outputProgress`, `RunSummary.progress`, shown by `app/updates/run-status.tsx`): one recursive list of `out/`, ignoring `README.md`. Needed files are `book.json`, `report.md` and `chapters/<id>.json` for each required chapter (analysis runs), or `findings.json` and `report.md` (prose runs). Nothing present is "prepared", some missing is "partial", all there is "complete". Only a complete run is checked for the Apply form and shown with problems; a partial one lists what is there and what is missing, says sync can take minutes, and has a Refresh link. The Updates list says Waiting for the agent, Output incomplete, Ready to review, or Applied. `loadRun` still validates whenever the main file is there, as before.
     - **Safety:** apply still compares the page's revision (an ETag hash in S3 mode) with the project's now and refuses on a mismatch. The history backup is written with `storage().write` to `history/<time>-apply/`, a visible path, so it syncs to the laptop. Only the `.keep` placeholders are dot objects.
     - **Validate on the laptop** reads only `request.json`, `context.json`, the snapshots, the protected files, `out/book.json`, `out/report.md` and `out/chapters/*.json` (or `findings.json`), never `out/README.md` or `.keep`. A test copies the bucket without dot paths to a temp folder and validates it.
6. **Moving in.**
   - Upload the book folder through remotely-save.
   - Point the app at it and sign in.
   - Smoke test: open the project, read a chapter, make an edit and see it reach the laptop, then prepare, run and apply a places run.
   - Then keep `.local/agent-target.json` for laptop runs only.

## Things to know
- **Keep the Atlas folder name without a leading dot.** remotely-save skips every path that starts with "." (only `.obsidian` has a setting), so a `.manuscript-atlas` folder would never reach the bucket. It also skips names starting with "_" unless "sync _ files" is turned on. To keep `Manuscript Atlas/` out of the way in Obsidian, add it under Settings → Files and links → Excluded files, which keeps it out of search, the graph and link suggestions. A small CSS snippet hiding `.nav-folder-title[data-path$="Manuscript Atlas"]` and the folder's children takes it out of the file explorer too.
- **Conflicts:** remotely-save resolves conflicts per file by time. Avoid editing Atlas JSON by hand on the laptop while the app is in use. The app's conditional writes protect its own edits, but they can't stop remotely-save overwriting the bucket copy with an older laptop copy. Keep remotely-save's conflict setting on "keep newer". obsidian-git history on the laptop stays the long-term undo.
- **No bucket version history:** R2 keeps no versions. The app's `history/` backups and the laptop's git history are the backups.
- **The public site:** until phase 1 lands, it should hold nothing private. Today it only has the bundled demo.
