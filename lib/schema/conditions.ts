import { z } from "zod";
import { recordId } from "./plotlines";

/** What the text says about where a place lies, relative to another place. */
export const conditionDirections = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export const conditionRelations = ["across-sea", "upriver", "downriver", "coast", "in", "in-sight"] as const;
export const conditionModes = ["foot", "horse", "cart", "ship"] as const;
export const conditionUnits = ["km", "days"] as const;
export type ConditionDirection = typeof conditionDirections[number];
export type ConditionRelation = typeof conditionRelations[number];
export type ConditionMode = typeof conditionModes[number];

const amount = z.number().min(0).max(100000);

export const distanceSchema = z.strictObject({
  min: amount.optional(),
  max: amount.optional(),
  unit: z.enum(conditionUnits),
  mode: z.enum(conditionModes).optional(),
});

export const conditionSchema = z.strictObject({
  /** The location this one is measured from. */
  to: recordId,
  distance: distanceSchema.optional(),
  direction: z.enum(conditionDirections).optional(),
  relation: z.enum(conditionRelations).optional(),
  /** The words of the text the condition rests on. */
  quote: z.string().trim().min(1).optional(),
}).superRefine((condition, context) => {
  const { distance } = condition;
  if (!distance && !condition.direction && !condition.relation) context.addIssue({ code: "custom", message: "Give a distance, a direction or a relation." });
  if (distance && distance.min === undefined && distance.max === undefined) context.addIssue({ code: "custom", message: "A distance needs a minimum or a maximum.", path: ["distance"] });
  if (distance && distance.max !== undefined && distance.max <= 0) context.addIssue({ code: "custom", message: "The maximum distance must be above 0.", path: ["distance", "max"] });
  if (distance && distance.min !== undefined && distance.max !== undefined && distance.min > distance.max) context.addIssue({ code: "custom", message: "The minimum distance is above the maximum.", path: ["distance"] });
});
export type Condition = z.infer<typeof conditionSchema>;

/** Why a list of conditions on location `self` is not usable: unknown or own target, or a bad shape. */
export function conditionProblems(self: string, conditions: unknown, known: Set<string>): string[] {
  const parsed = z.array(conditionSchema).safeParse(conditions);
  if (!parsed.success) return [...new Set(parsed.error.issues.map((issue) => issue.message))];
  const problems: string[] = [];
  for (const { to } of parsed.data) {
    if (to === self) problems.push("A place cannot be measured from itself.");
    else if (!known.has(to)) problems.push(`"${to}" is not a known place.`);
  }
  return problems;
}

const directionWords: Record<ConditionDirection, string> = {
  n: "north", ne: "northeast", e: "east", se: "southeast", s: "south", sw: "southwest", w: "west", nw: "northwest",
};
export const directionWord = (direction: ConditionDirection) => directionWords[direction];
const modeWords: Record<ConditionMode, string> = { foot: "on foot", horse: "by horse", cart: "by cart", ship: "by ship" };
export const modeWord = (mode: ConditionMode) => modeWords[mode];

const num = (value: number) => String(Math.round(value * 10) / 10);

/** The distance part in words: "2–4 days by horse", "at least 40 km". */
export function distanceWords({ min, max, unit, mode }: NonNullable<Condition["distance"]>) {
  const range = min !== undefined && max !== undefined ? (min === max ? num(min) : `${num(min)}–${num(max)}`)
    : min !== undefined ? `at least ${num(min)}` : `up to ${num(max ?? 0)}`;
  const one = (min ?? max) === 1 && (min === undefined || max === undefined || min === max);
  return `${range} ${unit === "days" && one ? "day" : unit}${mode ? ` ${modeWords[mode]}` : ""}`;
}

const relationWords: Record<ConditionRelation, (name: string) => string> = {
  "across-sea": (name) => `across the sea from ${name}`,
  upriver: (name) => `upriver from ${name}`,
  downriver: (name) => `downriver from ${name}`,
  coast: (name) => `on the coast of ${name}`,
  in: (name) => `inside ${name}`,
  "in-sight": (name) => `in sight of ${name}`,
};

/** A condition in plain words: "2–4 days by horse from Mediara", "East of Collis Regis", "Across the sea from Tristas". */
export function describeCondition(condition: Condition, name: string) {
  const parts: string[] = [];
  if (condition.distance) parts.push(`${distanceWords(condition.distance)} from ${name}`);
  if (condition.direction) parts.push(`${directionWord(condition.direction)} of ${name}`);
  if (condition.relation) parts.push(relationWords[condition.relation](name));
  const text = parts.join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
