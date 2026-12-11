import type { RunSummary } from "../../lib/runs";

export const kindLabels = {
  initial: "Full analysis", update: "Update",
  coach: "Prose coaching", voice: "Voice check", triage: "Verdicts on statistics", continuity: "Continuity check",
  "plot-logic": "Plot logic check",
};

export function runDate(createdAt: string) {
  return new Date(createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function runState({ appliedAt, hasOutput }: Pick<RunSummary, "appliedAt" | "hasOutput">) {
  return appliedAt ? "Applied" : hasOutput ? "Ready to review" : "Waiting for the agent";
}
