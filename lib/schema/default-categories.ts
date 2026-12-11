/** Arc categories offered in project setup and settings. */

/** Plot's default text, leaving to World and Mystery what they cover when they are in use. */
function plotDescription(world: boolean, mystery: boolean) {
  const others = [!mystery && "mysteries", !world && "factions"].filter(Boolean).join(", ");
  return `External goals, conflicts and events, including ${others ? `${others} and ` : ""}antagonists.`;
}

const world = { name: "World", ticked: false, description: "Politics, religions, factions and events larger than the main characters." };
const mystery = { name: "Mystery", ticked: false, description: "Questions the reader wants answered, and hidden truths revealed." };

export const defaultCategories = [
  { name: "Plot", ticked: true, description: plotDescription(false, false) },
  { name: "Character", ticked: true, description: "One character's inner change: belief, flaw, wound or identity." },
  { name: "Relationships", ticked: true, description: "Shifts in trust, love, rivalry or loyalty between characters." },
  { name: "Thematic", ticked: true,
    description: "A question or idea tested across several scenes or characters. Use only when it runs beyond one character's own change." },
  world,
  mystery,
];

type Entry = { name: string; description: string; included?: boolean };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const plotDefaults = [false, true].flatMap((a) => [false, true].map((b) => plotDescription(a, b)));

/**
 * Call when categories are added, removed, ticked or renamed. A Plot description the author has not
 * edited then stops claiming what World or Mystery covers. Edited descriptions are left alone.
 */
export function fitPlotDescription<T extends Entry>(categories: T[]): T[] {
  // A renamed World or Mystery still counts while it keeps its default description.
  const used = ({ name, description }: Entry) => categories.some((entry) => entry.included !== false
    && (sameName(entry.name, name) || entry.description === description));
  const fitted = plotDescription(used(world), used(mystery));
  return categories.map((entry) => plotDefaults.includes(entry.description) ? { ...entry, description: fitted } : entry);
}

/** Defaults whose name no category has yet. */
export function missingDefaults(categories: Entry[]) {
  return defaultCategories.filter(({ name }) => !categories.some((entry) => sameName(entry.name, name)));
}
