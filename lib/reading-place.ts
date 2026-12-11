/** Where you stopped reading, kept in the browser for each project. */
export type ReadingPlace = {
  chapterId: string;
  /** The block of text at the top of the window, or -1 above the text. */
  block: number;
  /** How far into that block, from 0 to 1. */
  within: number;
};

export const readingKey = (project: string) => `atlas-reading:${project}`;
/** Marks a link that returns to where you stopped, unlike a link to a quote or a note. */
export const resumeParameter = "resume";
/** Set while the chapter page shows the text alone. */
export const plainCookie = "atlas-plain";

export function parsePlace(stored: string | null | undefined): ReadingPlace | undefined {
  try {
    const { chapterId, block, within } = JSON.parse(stored ?? "");
    return typeof chapterId === "string" && Number.isInteger(block) && typeof within === "number"
      ? { chapterId, block, within } : undefined;
  } catch {
    return undefined;
  }
}

/** The chapter to read next: the one you were in, or the first when there is none or it is gone. */
export function resumeHref(stored: string | null | undefined, chapterIds: string[]) {
  const held = parsePlace(stored)?.chapterId;
  const chapterId = held !== undefined && chapterIds.includes(held) ? held : chapterIds[0];
  return `/chapters/${chapterId}?${resumeParameter}=1`;
}

/** What to keep on opening a chapter: the place already held in it, or else its start. */
export function openedPlace(stored: string | null | undefined, chapterId: string): ReadingPlace {
  const held = parsePlace(stored);
  return held?.chapterId === chapterId ? held : { chapterId, block: -1, within: 0 };
}

type Box = { top: number; height: number };

/** The place at the top of the window, from each block's position relative to it. */
export function placeAt(blocks: Box[]) {
  if (!blocks.length || blocks[0].top > 0) return { block: -1, within: 0 };
  const found = blocks.findIndex(({ top, height }) => top + height > 0);
  if (found < 0) return { block: blocks.length - 1, within: 1 };
  const { top, height } = blocks[found];
  return { block: found, within: height ? Math.min(1, Math.max(0, -top / height)) : 0 };
}

/** How far to scroll to be at a place again, or undefined for the top of the page. */
export function scrollFor(blocks: Box[], { block, within }: ReadingPlace) {
  const found = blocks[Math.min(block, blocks.length - 1)];
  return block < 0 || !found ? undefined : found.top + within * found.height;
}
