import "server-only";
import { readManuscriptChapter } from "./chapter-source";
import type { Manuscript } from "./manuscript";
import { readerComments } from "./reader-text";

/** The author's `%%comments%%` in every chapter, in reading order. */
export async function bookComments(data: Manuscript, filename: string, sourcePath: string | undefined) {
  return Promise.all(data.chapters.map(async (chapter, index) => {
    const sources = await readManuscriptChapter(filename, sourcePath, chapter);
    const comments = sources.flatMap(({ markdown }) => markdown === undefined ? [] : readerComments(markdown));
    return { id: chapter.id, title: chapter.title, number: index + 1, comments };
  }));
}

export function commentTotals(chapters: { comments: { words: number }[] }[]) {
  const all = chapters.flatMap(({ comments }) => comments);
  return { comments: all.length, words: all.reduce((total, { words }) => total + words, 0) };
}

export function countLabel({ comments, words }: { comments: number; words: number }) {
  const one = (count: number, word: string) => `${new Intl.NumberFormat("en").format(count)} ${word}${count === 1 ? "" : "s"}`;
  return `${one(comments, "comment")} · ${one(words, "word")} in comments`;
}
