"use client";

import { useEffect } from "react";
import { rememberSavedProject, type SavedProject } from "./saved-projects";

export function RememberProject({ id, title }: SavedProject) {
  useEffect(() => {
    rememberSavedProject({ id, title });
  }, [id, title]);
  return null;
}
