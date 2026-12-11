/** How record fields and their values are written out for the author. */
import { describeCondition, type Condition } from "./schema/conditions";
import { placeTypeLabels, type PlaceType } from "./schema/place-types";
import { timeOfDayLabels } from "./schema/story";

export type ValueNames = {
  characters: Record<string, string>;
  locations: Record<string, string>;
  chapters: Record<string, string>;
  scenes: Record<string, string>;
  categories: Record<string, string>;
};

const labels: Record<string, string> = {
  genre: "Genre", tense: "Tense", pov: "Point of view", name: "Name", title: "Title", aliases: "Also called", role: "Role",
  startingSituation: "Starting situation", goal: "Goal", pressure: "Pressure", latestState: "Latest state", summary: "Summary",
  mentionedPlaces: "Places mentioned", primaryLocationId: "Main setting", povId: "Point of view", characterIds: "Characters",
  time: "Time", place: "Place", locationId: "Map location", change: "What changes", readerNote: "First-read observation",
  excerpt: "Excerpt", term: "Term", definition: "Definition", details: "Details", visibleFromChapterId: "Show from chapter",
  category: "Category", description: "Description", turningPoints: "Turning points", beats: "Beats",
  purpose: "Purpose", conflict: "Conflict", outcome: "Outcome", openingHook: "Opening hook", closingHook: "Closing hook",
  storyOrder: "Story order", storyTime: "Story time", storyCertainty: "How sure the time is", storyDay: "Story day",
  timeOfDay: "Time of day", storyPeriod: "Period before the story", approximate: "About", setup: "Setup", payoff: "Payoff",
  status: "Status", openedSceneId: "Set up in", closedSceneId: "Paid off in", readerSceneId: "Reader learns it in", fact: "Fact",
  knows: "Who knows", events: "Whereabouts", characterId: "Character", sceneId: "Scene", how: "How", holderId: "Held by", state: "State",
  type: "Type", parentId: "Inside", conditions: "Conditions", population: "Estimated population", density: "Population density",
  "readingExperience.tension": "Tension", "readingExperience.pace": "Pace", readingExperience: "Tension and pace",
};

export function fieldLabel(field: string, names?: ValueNames) {
  if (labels[field]) return labels[field];
  const [list, scene] = field.split(/\.(.*)/);
  if (list === "knows") return `What ${names?.characters[scene] ?? scene} knows`;
  if (list === "events") return `State at ${names?.scenes[scene] ?? scene}`;
  if (list === "turningPoints" || list === "beats") {
    return `${list === "beats" ? "Beat" : "Turning point"} at ${names?.scenes[scene] ?? scene}`;
  }
  return field;
}

export function showValue(value: unknown, field: string, names: ValueNames): string {
  if (value === undefined || value === null || value === "") return "(none)";
  const lookup = ["povId", "characterIds", "characterId", "holderId"].includes(field) ? names.characters
    : ["sceneId", "openedSceneId", "closedSceneId", "readerSceneId"].includes(field) ? names.scenes
    : field === "locationId" || field === "primaryLocationId" || field === "parentId" ? names.locations
    : field === "visibleFromChapterId" ? names.chapters
    : field === "category" ? names.categories : undefined;
  if (field === "conditions" && Array.isArray(value)) {
    return value.map((entry) => describeCondition(entry as Condition, names.locations[(entry as Condition).to] ?? (entry as Condition).to)).join(" · ") || "(none)";
  }
  if (Array.isArray(value)) {
    return value.map((entry) => typeof entry === "object" ? showValue(entry, field, names) : lookup?.[String(entry)] ?? String(entry))
      .join(", ") || "(none)";
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field === "type") return placeTypeLabels[value as PlaceType] ?? String(value);
  if (field === "timeOfDay") return timeOfDayLabels[value as keyof typeof timeOfDayLabels] ?? String(value);
  if (typeof value === "object") {
    const { score, reason, kind, summary, description } = value as Record<string, unknown>;
    if (score !== undefined) return `${score}/5. ${reason}`;
    if (summary !== undefined) return kind ? `${kind}: ${summary}` : String(summary);
    if (description !== undefined) return String(description);
    return Object.entries(value).map(([name, entry]) => `${fieldLabel(name)}: ${showValue(entry, name, names)}`).join("; ");
  }
  return lookup?.[String(value)] ?? String(value);
}
