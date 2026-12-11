import { describe, expect, it } from "vitest";
import { openedPlace, parsePlace, placeAt, readingKey, resumeHref, scrollFor } from "../lib/reading-place";

const chapters = ["one", "two"];
const held = JSON.stringify({ chapterId: "two", block: 3, within: .5 });

describe("reading place", () => {
  it("is kept apart for each project", () => {
    expect(readingKey("bundled-demo")).not.toBe(readingKey("local-file:abc"));
  });

  it("returns to the chapter you were in, or the first", () => {
    expect(resumeHref(held, chapters)).toBe("/chapters/two?resume=1");
    expect(resumeHref(null, chapters)).toBe("/chapters/one?resume=1");
    expect(resumeHref(held, ["one", "three"])).toBe("/chapters/one?resume=1");
    expect(resumeHref("not json", chapters)).toBe("/chapters/one?resume=1");
  });

  it("ignores anything else that was stored", () => {
    for (const bad of [null, "", "null", "5", JSON.stringify({ chapterId: "two" })]) expect(parsePlace(bad)).toBeUndefined();
  });

  it("keeps the place when the same chapter is opened again, and starts another at its top", () => {
    expect(openedPlace(held, "two")).toEqual({ chapterId: "two", block: 3, within: .5 });
    expect(openedPlace(held, "one")).toEqual({ chapterId: "one", block: -1, within: 0 });
  });

  it("finds the block at the top of the window and the way back to it", () => {
    const at = (scrolled: number) => [100, 220, 340].map((top) => ({ top: top - scrolled, height: 100 }));
    expect(placeAt(at(0))).toEqual({ block: -1, within: 0 });
    expect(placeAt(at(270))).toEqual({ block: 1, within: .5 });
    // Between two blocks, the next one starts.
    expect(placeAt(at(210))).toEqual({ block: 1, within: 0 });
    expect(placeAt(at(900))).toEqual({ block: 2, within: 1 });
    expect(placeAt([])).toEqual({ block: -1, within: 0 });
    expect(scrollFor(at(0), { chapterId: "one", block: 1, within: .5 })).toBe(270);
    expect(scrollFor(at(0), { chapterId: "one", block: -1, within: 0 })).toBeUndefined();
    // The text got shorter since.
    expect(scrollFor(at(0), { chapterId: "one", block: 9, within: 0 })).toBe(340);
  });
});
