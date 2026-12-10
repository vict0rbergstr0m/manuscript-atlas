# Manuscript Atlas

A local Next.js notebook for chapters, scenes, characters, and revision notes. The app repository and vault data live in separate folders.

## Run locally

Requires Node.js 20.9 or later and npm. Set `ATLAS_DATA_DIR` in an untracked `.env.local` file to the absolute path of the data folder in your Obsidian vault. Quote the path if it contains spaces.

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

- Put master JSON files in the vault data folder. The app opens `manuscript.json` on first use when available. Choose **Open manuscript** to switch files. The browser remembers the selection.
- Edit the master in the vault and refresh the browser. The master has a title and chapter, scene, and character arrays. Array order sets chapter and scene order. Keep record IDs stable when renaming or moving records. Scene POVs and cast members reference character IDs, and turning points reference scene IDs. Set the optional chapter `wordCount` when you have a count for the timeline.
- Add or edit revision notes on chapter, scene, and character pages. A master named `book-two.json` has its own `book-two.notes.json` file in the same folder. It is created on the first save. Notes can be open, in progress, or resolved.
- If you use Obsidian Sync, enable **Sync all other types** for JSON. Edit notes on one device at a time because Obsidian Sync resolves conflicting JSON updates by keeping the last modified file. [Obsidian Sync settings](https://obsidian.md/help/sync/settings) · [Conflict behavior](https://obsidian.md/help/sync/troubleshoot)

Run `npm run check` to check types.
