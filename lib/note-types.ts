export const noteStatuses = {
  open: "Open",
  "in-progress": "In progress",
  resolved: "Resolved",
} as const;

export type NoteStatus = keyof typeof noteStatuses;
export type NoteTarget = "chapter" | "scene" | "character";

export type NoteFields = {
  title: string;
  body: string;
  status: NoteStatus;
};

export type Note = NoteFields & {
  id: string;
  targetType: NoteTarget;
  targetId: string;
  revision: string;
};

export type NoteFormState = {
  attempt: string;
  fields: NoteFields;
  revision: string;
  message?: string;
  error?: boolean;
  conflict?: boolean;
};
