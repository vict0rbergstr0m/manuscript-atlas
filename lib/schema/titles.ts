/**
 * Titles kept apart from names: "Sir" + "Davos". Data from before characters had a `title` is split when
 * it is read; no file is rewritten. Names are only split when a real name remains, so "The King",
 * "Tobi's father" and "The head nurse" stay whole.
 */
const words = (text: string) => text.trim().split(/\s+/);

const titles = words(`mr mrs ms mx miss dr prof professor sir dame lady lord madam madame master mistress mister monsieur
  king queen prince princess duke duchess count countess baron baroness emperor empress
  captain colonel general major sergeant lieutenant corporal private commander admiral marshal officer constable inspector detective guard soldier
  reverend father mother brother sister saint st bishop archbishop abbot abbess deacon priest priestess friar monk nun pope cardinal elder
  judge mayor governor chief uncle aunt auntie grandfather grandmother grandpa grandma doctor nurse`);
/** Part of a title when one follows ("Grand Marshal"), but not a title alone ("Old Tom"). */
const modifiers = words("grand great high arch vice deputy head senior junior old young first");

/** Titles, articles and ordinary words that can stand in a character's name but never name them alone. */
export const notFirstNames = new Set([...titles, ...modifiers, ...words(`a an the my his her their our your this that
  king dear little big poor superior papa mama dad mom mum son daughter wife husband widow
  man woman boy girl child baby giant stranger maid servant cook driver keeper porter clerk smith hunter
  village town city house unknown unnamed narrator second third last new other one two three
  and or of in on at to for from with by no not will may`)]);

/** Lower-case words that belong to a name, so that "Ada van Holt" is not read as a description. */
export const particles = new Set(words("van von de del della da di du la le der den ter ten al el bin ibn ap of y af av"));

export const bare = (word: string) => word.replace(/[.,]+$/, "");
export const capital = (word: string) => /^\p{Lu}/u.test(word);
/** Names said through someone else, and descriptions. */
export const described = (name: string) => /^(the|a|an)\s/i.test(name) || /(['’]s|s['’])(\s|$)/u.test(name);

type Glossary = object[];

/** The book's own titles and orders are in its glossary. */
export function titleTerms(...glossaries: (Glossary | undefined)[]) {
  return new Set(glossaries.flatMap((list) => (list ?? []) as { term?: unknown; aliases?: unknown }[])
    .flatMap(({ term, aliases }) => [term, ...Array.isArray(aliases) ? aliases : []])
    .flatMap((term) => typeof term === "string" ? [term.trim().toLowerCase()] : []));
}

export function splitName(written: string, terms: Set<string>): { name: string; title?: string } {
  const name = written.trim().normalize("NFC");
  const all = name.split(/\s+/);
  if (described(name)) return { name };
  let end = 0;
  let titled = false;
  for (; end < all.length; end++) {
    const word = bare(all[end]).toLowerCase();
    if (titles.includes(word) || terms.has(word)) titled = true;
    else if (!modifiers.includes(word)) break;
  }
  if (!titled) return { name };
  // What is left has to be somebody's own name, apart from an epithet or a remark after it.
  const rest = all.slice(end).join(" ").replace(/\([^)]*\)/g, " ").split(",")[0].replace(/\sthe\s+\p{Lu}.*$/u, "").trim();
  const own = rest.split(/\s+/).map(bare);
  const ordinary = (word: string) => notFirstNames.has(word.toLowerCase()) || terms.has(word.toLowerCase());
  const real = rest !== "" && own[0].length > 1 && capital(own[0]) && !ordinary(own[0]) &&
    own.every((word) => capital(word) || particles.has(word.toLowerCase()));
  return real ? { title: all.slice(0, end).join(" "), name: all.slice(end).join(" ") } : { name };
}

/** Drops a title written again at the start of the name. */
export function withoutTitle(name: string, title: string) {
  return name.startsWith(`${title} `) ? name.slice(title.length).trim() : name;
}

/**
 * A stored character with its title apart. A record that has a `title` key has decided: null or empty
 * means none. Apply once, to what is stored; the result is not to be split again.
 */
export function splitCharacter<T extends object>(record: T, terms: Set<string>): T {
  const { name, title } = record as { name?: unknown; title?: unknown };
  if (typeof name !== "string") return record;
  if (!Object.hasOwn(record, "title")) return { ...record, ...splitName(name, terms) };
  const next = { ...record } as T & { name: string; title?: unknown };
  if (typeof title === "string" && title.trim()) next.name = withoutTitle(name, title.trim());
  else delete next.title;
  return next;
}

/** "Sir Davos": how a character is written out where a full label is natural. */
export function fullName({ name, title }: { name: string; title?: string }) {
  return title ? `${title} ${name}` : name;
}
