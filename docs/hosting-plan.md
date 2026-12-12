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
   - The run prompt names the run folder by its path inside the vault. A per-device setting, or the CLI, resolves it on the laptop, so the agent works on the local copy.
   - The run page says when `out/` hasn't synced up yet.
   - The validate CLI keeps working on local folders.
   - Still tied to 127.0.0.1 in S3 mode: the update/run actions, project upgrade, and prose-authors (`isLocalHost`), and the zenity buttons in upgrade.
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
