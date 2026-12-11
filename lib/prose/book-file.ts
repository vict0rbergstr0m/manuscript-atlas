/** A book file the author owns, as chapters of paragraphs ready to measure. */
import path from "node:path";
import { BookFileError, epubChapters } from "./epub";
import { cleanParagraphs, plainParagraphs, type Preparation } from "./import";
import { measureStyle } from "./style";
import { proseParagraphs } from "./text";

export { BookFileError };

export const maxBookFile = 30 * 1024 * 1024;
const maxText = 10 * 1024 * 1024;

function decodeText(bytes: Buffer) {
  if (bytes.length > maxText) throw new BookFileError("This text file is larger than 10 MB.");
  if (bytes.includes(0)) throw new BookFileError("This does not look like a plain text file. Save it as UTF-8.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function bookFileChapters(name: string, bytes: Buffer, preparation: Preparation = {}) {
  if (bytes.length > maxBookFile) throw new BookFileError("The file is larger than 30 MB.");
  const type = path.extname(name).toLowerCase();
  if (type === ".epub") return epubChapters(bytes).map((paragraphs) => cleanParagraphs(paragraphs, preparation));
  if (type === ".txt") return [plainParagraphs(decodeText(bytes), preparation)];
  // Markdown is read as the manuscript is.
  if (type === ".md") return [proseParagraphs(decodeText(bytes))];
  throw new BookFileError("Choose a .txt, .md or .epub file.");
}

export function measureBookFile(name: string, bytes: Buffer, preparation: Preparation = {}) {
  const numbers = measureStyle(bookFileChapters(name, bytes, preparation));
  if (numbers.words < 1000) throw new BookFileError("Fewer than 1,000 words of prose were found, too few to compare.");
  return numbers;
}
