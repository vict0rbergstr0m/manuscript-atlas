/**
 * The names the prose may use for each character: the name, the listed aliases, and implicit ones worked
 * out when matching and never saved. Those are the first name ("Ada" for "Ada Vell"), and for a character
 * with a title, "Title Name", "Title First" and "Title Surname". A title alone is never one of them.
 * Every place that matches character names in text uses this.
 */
import type { Manuscript } from "./manuscript";
import { buildPlaces } from "./places";
import { bare, capital, described, fullName, notFirstNames, particles, titleTerms } from "./schema/titles";

/**
 * The words of a name that could be somebody's own, without leading titles. None for descriptions
 * ("The burned man", "Village elder") and for names said through someone else ("Ada's father").
 */
function ownWords(name: string, terms: Set<string>) {
  const plain = name.normalize("NFC").replace(/\([^)]*\)/g, " ").split(",")[0].trim();
  if (described(plain)) return [];
  const all = plain.split(/\s+/).map(bare);
  const ordinary = (word: string) => notFirstNames.has(word.toLowerCase()) || terms.has(word.toLowerCase());
  const start = all.findIndex((word) => !ordinary(word));
  if (start < 0) return [];
  const rest = all.slice(start);
  if (rest.some((word) => !capital(word) && !particles.has(word.toLowerCase()))) return [];
  return rest.filter((word) => word.length > 1 && capital(word) && !ordinary(word));
}

/** "Vell" of "Ada Vell", "van Aar" of "Nils van Aar". */
function surname(name: string, own: string[]) {
  if (own.length < 2) return;
  const all = name.normalize("NFC").replace(/\([^)]*\)/g, " ").split(",")[0].trim().split(/\s+/).map(bare);
  const particle = all.findIndex((word, index) => index > 0 && particles.has(word.toLowerCase()));
  return particle > 0 ? all.slice(particle).join(" ") : own.at(-1);
}

export function characterNames(data: Manuscript) {
  const terms = titleTerms(data.glossary);
  const characters = data.characters.map(({ id, name, title, aliases }) => {
    const own = ownWords(name, terms);
    const explicit = [name, ...aliases ?? [], ...title ? [fullName({ name, title })] : []].map((entry) => entry.trim().normalize("NFC"));
    const last = surname(name, own);
    const titled = title ? [own[0], last].flatMap((word) => word ? [`${title} ${word}`.normalize("NFC")] : []) : [];
    return { id, explicit, own, titled };
  });
  // A word that is also a place or a glossary term would make links to those ambiguous.
  const taken = new Set([...terms, ...[...buildPlaces(data).places.values()].flatMap((place) => place.names)
    .map((entry) => entry.toLowerCase())]);

  return new Map(characters.map(({ id, explicit, own, titled }) => {
    const free = (form: string) => !taken.has(form.toLowerCase()) &&
      !characters.some((other) => other.id !== id && other.explicit.some((entry) => entry.toLowerCase() === form.toLowerCase()));
    const [first] = own;
    const claimed = first !== undefined && free(first) && !characters.some((other) => other.id !== id && other.own.includes(first));
    return [id, [...new Set([...explicit, ...titled.filter(free), ...claimed ? [first] : []])]];
  }));
}
