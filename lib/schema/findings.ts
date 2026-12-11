/** AI opinions about the prose, the story's continuity and its logic: what an agent writes, what the app keeps, and how reruns merge. Pure. */
import { createHash } from "node:crypto";
import { z } from "zod";
import { containsQuote, squeeze } from "../quote-match";
import { recordId } from "./plotlines";

/** Run kinds that write findings, not the analysis. */
export const proseKinds = ["coach", "voice", "triage", "continuity", "plot-logic"] as const;
export type ProseKind = (typeof proseKinds)[number];

export function isProseKind(kind: string): kind is ProseKind {
  return (proseKinds as readonly string[]).includes(kind);
}

/** Triage types are the flag types of the statistics. */
export const findingTypes = {
  coach: ["telling", "dialogue", "clarity", "rhythm", "construction"],
  voice: ["narration", "speech"],
  continuity: ["continuity"],
  "plot-logic": ["plot-logic"],
} as const;

/** Kinds about the story, not the prose: shown on the Story page, comparing with the whole book. */
export const storyKinds = ["continuity", "plot-logic"] as const satisfies readonly ProseKind[];
export type StoryKind = (typeof storyKinds)[number];

export function isStoryKind(kind: string): kind is StoryKind {
  return (storyKinds as readonly string[]).includes(kind);
}

export const verdicts = ["problem", "intentional", "unsure"] as const;
export type Verdict = (typeof verdicts)[number];

const text = z.string().trim().min(1);

export const findingOutputSchema = z.strictObject({
  /** The agent's own label, to tell findings apart in this file. The app makes its own ID. */
  id: text.max(80),
  type: text,
  chapterId: recordId,
  quote: text,
  /** A passage that shows what `quote` differs from or repeats. */
  otherQuote: text.optional(),
  characterId: recordId.optional(),
  flagKey: text.optional(),
  verdict: z.enum(verdicts),
  comment: text,
  rewrite: text.optional(),
  /** Plot logic: what the book would need to answer the question in `comment`. */
  needs: text.optional(),
});
export type FindingOutput = z.infer<typeof findingOutputSchema>;
export const findingsOutputSchema = z.strictObject({ findings: z.array(findingOutputSchema) });

const storedFindingSchema = findingOutputSchema.strip().extend({
  kind: z.enum(proseKinds),
  runId: z.string(),
  createdAt: z.string(),
  /** Where `otherQuote` was found. */
  otherChapterId: recordId.optional(),
});
export type Finding = z.infer<typeof storedFindingSchema>;

export const findingsFileSchema = z.object({ schemaVersion: z.literal(2), findings: z.array(storedFindingSchema) });
export type FindingsFile = z.infer<typeof findingsFileSchema>;

export const emptyFindings = (): FindingsFile => ({ schemaVersion: 2, findings: [] });

export function findingsPath(masterPath: string) {
  return masterPath.replace(/\.json$/i, ".findings.json");
}

/** What the author file keeps about a finding they dismissed, so it can be shown and not raised again. */
export const dismissedSchema = z.object({
  kind: z.enum(proseKinds),
  type: z.string(),
  chapterId: recordId,
  quote: z.string(),
  comment: z.string(),
  characterId: recordId.optional(),
  flagKey: z.string().optional(),
  /** Continuity notes are about two passages; both tell them apart. */
  otherQuote: z.string().optional(),
  needs: z.string().optional(),
});
export type Dismissed = z.infer<typeof dismissedSchema>;

export function dismissedRecord({ kind, type, chapterId, quote, comment, characterId, flagKey, otherQuote, needs }: Finding): Dismissed {
  return { kind, type, chapterId, quote, comment, ...(characterId ? { characterId } : {}), ...(flagKey ? { flagKey } : {}),
    ...(kind === "continuity" && otherQuote ? { otherQuote } : {}), ...(needs ? { needs } : {}) };
}

/** The author's dismissed findings by ID. Entries of another shape are left alone. */
export function dismissedFindings(status: Record<string, unknown>) {
  return new Map(Object.entries(status).flatMap(([id, entry]) => {
    const parsed = dismissedSchema.safeParse(entry);
    return parsed.success ? [[id, parsed.data] as const] : [];
  }));
}

/** The same point about the same words keeps its ID, so a rerun does not undo a dismissal. */
export function findingId(kind: ProseKind, finding: Pick<FindingOutput, "type" | "chapterId" | "quote" | "characterId" | "flagKey" | "otherQuote">) {
  const parts = kind === "triage" ? [kind, finding.flagKey]
    : [kind, finding.type, finding.chapterId, squeeze(finding.quote), finding.characterId ?? "",
      ...(kind === "continuity" ? [squeeze(finding.otherQuote ?? "")] : [])];
  return `f-${createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 20)}`;
}

/** What one run was about. A rerun of the same scope replaces its findings. */
export const scopeSchema = z.object({
  chapterIds: z.array(recordId),
  /** Coaching on one passage of the chapter, as reader-visible text. */
  passage: z.string().optional(),
  /** Verdict runs: the flag types asked about. */
  types: z.array(z.string()).optional(),
  /** Verdict runs: the keys of every flag of those types in those chapters when the run was prepared. */
  present: z.array(z.string()).optional(),
});
export type Scope = z.infer<typeof scopeSchema>;

const flagItemSchema = z.looseObject({ key: z.string(), type: z.string(), chapterId: recordId, sentence: z.string() });

/** `context.json` of a prose run. */
export const proseContextSchema = z.looseObject({
  kind: z.enum(proseKinds),
  scope: scopeSchema,
  characters: z.array(z.looseObject({ id: recordId, name: z.string() })),
  dismissed: z.array(dismissedSchema),
  flags: z.array(flagItemSchema).default([]),
  /** Plot logic: what the author wrote for this run only. */
  note: z.string().optional(),
});
export type ProseContext = z.infer<typeof proseContextSchema>;

export function wasDismissed(dismissed: Dismissed[], kind: ProseKind, finding: FindingOutput) {
  return dismissed.some((entry) => entry.kind === kind && (kind === "triage"
    ? entry.flagKey === finding.flagKey
    : entry.type === finding.type && entry.chapterId === finding.chapterId && squeeze(entry.quote) === squeeze(finding.quote)
      && (kind !== "continuity" || squeeze(entry.otherQuote ?? "") === squeeze(finding.otherQuote ?? ""))));
}

function inScope(finding: Finding, kind: ProseKind, scope: Scope, sent: Set<string>) {
  if (finding.kind !== kind || !scope.chapterIds.includes(finding.chapterId)) return false;
  if (kind === "triage") {
    if (!scope.types?.includes(finding.type)) return false;
    // Judged now, or about a sentence that no longer exists. Other verdicts stay.
    return sent.has(finding.flagKey!) || !scope.present?.includes(finding.flagKey!);
  }
  return scope.passage === undefined || containsQuote(scope.passage, finding.quote);
}

/**
 * The findings after applying a run. Earlier findings of the run's scope make way for the new ones;
 * the rest, and everything the author dismissed, stay.
 */
export function mergeFindings(earlier: Finding[], incoming: Finding[], { kind, scope, sent = [], dismissed }:
  { kind: ProseKind; scope: Scope; sent?: string[]; dismissed: Set<string> }) {
  const keys = new Set(sent);
  const replaced = earlier.filter((finding) => !dismissed.has(finding.id) && inScope(finding, kind, scope, keys));
  const gone = new Set(replaced);
  const kept = earlier.filter((finding) => !gone.has(finding));
  const ids = new Set(kept.map(({ id }) => id));
  const added = incoming.filter(({ id }) => !ids.has(id));
  // A new finding on a kept ID that was not dismissed is a newer reading of the same words.
  const renewed = new Map(incoming.filter(({ id }) => ids.has(id) && !dismissed.has(id)).map((finding) => [finding.id, finding]));
  return { findings: [...kept.map((finding) => renewed.get(finding.id) ?? finding), ...added], added, replaced, kept };
}
