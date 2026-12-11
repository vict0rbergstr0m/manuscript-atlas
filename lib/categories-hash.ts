import { createHash } from "node:crypto";
import type { Category } from "./schema/layers";

/** Changes when a category is added, removed, renamed, or described differently. */
export function categoriesHash(categories: Category[]) {
  const parts = categories.map(({ id, name, description }) => [id, name, description]).sort(([a], [b]) => a.localeCompare(b));
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
