import type { RunSummary } from "../../lib/runs";

export const kindLabels = {
  initial: "Full analysis", update: "Update",
  coach: "Prose coaching", voice: "Voice check", triage: "Verdicts on statistics", continuity: "Continuity check",
  "plot-logic": "Plot logic check", places: "Places check",
};

export function runDate(createdAt: string) {
  return new Date(createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function runState({ appliedAt, progress }: Pick<RunSummary, "appliedAt" | "progress">) {
  return appliedAt ? "Applied" : progress.stage === "complete" ? "Ready to review" : progress.stage === "partial" ? "Output incomplete" : "Waiting for the agent";
}
