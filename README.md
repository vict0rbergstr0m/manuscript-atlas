# Manuscript Atlas

A local Next.js notebook with chapters, scene records, character sheets, and revision notes. The included sample, *The Lantern Archive*, is fictional.

## Run locally

Requires Node.js 20.9 or later and npm. From this directory:

```sh
npm ci
npm run dev
```

Open [the notebook](http://127.0.0.1:3000). For a production build, run `npm run build` and `npm start`.

## Update the project

- Edit [the manuscript records](data/manuscript.json) to add chapters, scenes, or characters. Array order determines chapter and scene order. Set the optional chapter `wordCount` when you have a count for the timeline. Keep IDs stable when renaming or moving records. Scene POVs and cast members reference character IDs. Turning points and notes reference the appropriate record IDs.
- When replacing the sample, set `sample` to `false` and replace the sample notes with an empty array. Use the dev server while editing manuscript records, or rebuild before running in production mode.
- Add or edit revision notes on chapter, scene, and character pages. Saving changes updates [the notes file](data/notes.json) and assigns a new revision ID. Notes can be open, in progress, or resolved.
- Run one local server against these files. Stop it before changing the notes file directly. Commit JSON changes to Git when you want to keep a snapshot.

Run `npm run check` to check types.
