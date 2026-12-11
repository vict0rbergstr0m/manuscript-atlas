/** A made-up version 1 master with every kind of data the upgrade moves. */
const chapter = (id: string, extra: object = {}) => ({ id, title: `Chapter ${id}`, summary: `About ${id}.`, ...extra });
const scene = (id: string, chapterId: string, extra: object = {}) =>
  ({ id, chapterId, title: `Scene ${id}`, characterIds: ["ada"], goal: "", change: "", readerNote: "", ...extra });
const character = (id: string, name: string, turningPoints: object[] = []) =>
  ({ id, name, role: "", startingSituation: "", goal: "", pressure: "", latestState: "", turningPoints });
const beat = (sceneId: string, kind: string) => ({ sceneId, kind, summary: "Something happens." });

export const bookV1 = () => ({
  title: "The Salt Ledger",
  customNote: "kept",
  chapters: [
    chapter("one", {
      sourcePath: "../Chapters/01 Arrival.md",
      characterLocations: { bo: { status: "at", locationId: "quay" } },
    }),
    chapter("two", { sourcePaths: ["../Chapters/Interlude.md", "../Chapters/02 Tide.md"] }),
    chapter("three"),
  ],
  scenes: [
    scene("s1", "one", { locationId: "quay", povId: "ada", place: "The Quay" }),
    scene("s2", "two", { place: "Counting house", characterIds: ["ada", "bo"] }),
    scene("s3", "three", { characterIds: ["bo"] }),
  ],
  characters: [
    character("ada", "Ada", [{ sceneId: "s2", description: "Decides." }]),
    character("bo", "Bo"),
  ],
  glossary: [{ id: "ledger", term: "Salt ledger", definition: "A book of debts." }],
  placeAliases: { "The Quay": ["the dock"] },
  placeDetails: { "map-quay": { description: "Wet stones." } },
  map: { image: "map.png", locations: [{ id: "quay", name: "The Quay", x: 10, y: 20 }] },
  acts: [{ id: "act-1", title: "Act One", startChapterId: "one", endChapterId: "three" }],
  plotlines: [
    { id: "debt", title: "The debt", category: "Main Story", characterIds: ["ada"], beats: [beat("s1", "start"), beat("s2", "turn"), beat("s3", "resolution")] },
    { id: "bond", title: "The bond", category: "main story", beats: [beat("s2", "start"), beat("s3", "development")] },
  ],
  plotConnections: [{ kind: "crossover", sceneId: "s2", plotIds: ["debt", "bond"], summary: "They meet." }],
});

export const folder = {
  chapterFolder: "../Chapters",
  files: ["01 Arrival.md", "02 Tide.md", "03 Ebb.md", "03 Ebb rewrite.md", "Interlude.md"].map((name) => `../Chapters/${name}`),
};
