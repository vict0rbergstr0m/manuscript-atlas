import type { Manuscript } from "./manuscript";

export function glossaryThrough(data: Manuscript, chapterId?: string) {
  const cutoff = chapterId === undefined ? data.chapters.length - 1 : data.chapters.findIndex(({ id }) => id === chapterId);
  if (chapterId !== undefined && cutoff === -1) return [];
  return (data.glossary ?? []).filter(({ visibleFromChapterId }) =>
    !visibleFromChapterId || data.chapters.findIndex(({ id }) => id === visibleFromChapterId) <= cutoff);
}

export function glossaryHref(id?: string, chapter?: string) {
  return `/glossary${id ? `/${id}` : ""}${chapter ? `?${new URLSearchParams({ chapter })}` : ""}`;
}
