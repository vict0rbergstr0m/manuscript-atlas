import type { Editing } from "../../lib/editing";
import { before } from "./parts";
import type { Field } from "./record-form";

type Simple = [name: string, label: string, type: "text" | "area" | "list", value: string | string[] | undefined];

/** Text fields of one record, each knowing what it was before the author's edit. */
export function textFields(editing: Editing, record: string, entries: Simple[]): Field[] {
  return entries.map(([name, label, type, value]) => ({
    name, label, type, value: Array.isArray(value) ? value.join("\n") : value ?? "", ...before(editing, record, name),
  }));
}

export function chapterOptions({ names, options }: Editing, none: string) {
  return options(Object.fromEntries(Object.entries(names.chapters).map(([id, title], index) => [id, `Chapter ${index + 1} · ${title}`])), none);
}
