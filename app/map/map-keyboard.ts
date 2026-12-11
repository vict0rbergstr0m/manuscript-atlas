type DeleteKey = Pick<KeyboardEvent, "key" | "defaultPrevented" | "repeat" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

export function selectionForDelete(event: DeleteKey, typing: boolean, enabled: boolean, selected: Set<string>, spot?: string, road?: string) {
  if (event.key !== "Delete" || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || typing || !enabled) return;
  const ids = selected.size ? selected : new Set([...(spot ? [spot] : []), ...(road ? [road] : [])]);
  return ids.size ? ids : undefined;
}
