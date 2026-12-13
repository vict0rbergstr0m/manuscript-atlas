type DeleteKey = Pick<KeyboardEvent, "key" | "defaultPrevented" | "repeat" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

export function selectionForDelete(event: DeleteKey, typing: boolean, enabled: boolean, selected: Set<string>, spot?: string, road?: string) {
  if (event.key !== "Delete" || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || typing || !enabled) return;
  const ids = selected.size ? selected : new Set([...(spot ? [spot] : []), ...(road ? [road] : [])]);
  return ids.size ? ids : undefined;
}

export type Shortcut = "select" | "box" | "road" | "search" | "zoom-in" | "zoom-out" | "reset" | "pan-left" | "pan-right" | "pan-up" | "pan-down" | "undo" | "redo" | "back" | "open" | "help";
type ShortcutKey = Pick<KeyboardEvent, "key" | "defaultPrevented" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const letters: Record<string, Shortcut> = { v: "select", b: "box", r: "road", o: "open" };
const arrows: Record<string, Shortcut> = { ArrowLeft: "pan-left", ArrowRight: "pan-right", ArrowUp: "pan-up", ArrowDown: "pan-down" };

const textFields = "textarea, select, [contenteditable]:not([contenteditable=false]), input:not([type]), input:is([type=text], [type=search], [type=number], [type=email], [type=url], [type=tel], [type=password])";

/** Whether the keys are going into a field that takes text (or a choice by typing), which keeps them to itself. */
export function inTextField(target: EventTarget | null) {
  return typeof Element !== "undefined" && target instanceof Element && Boolean(target.closest(textFields));
}

/**
 * What a key press asks of the map. Nothing while the author types in a field, so their own undo and letters stay theirs.
 * `scrolls` says the focus is on something that scrolls with the arrow keys (the panel), which keeps them.
 */
export function shortcutFor(event: ShortcutKey, typing: boolean, scrolls = false): Shortcut | undefined {
  if (typing || event.defaultPrevented) return;
  const { key } = event, command = event.ctrlKey || event.metaKey;
  if (command && !event.altKey) {
    const lower = key.toLowerCase();
    if (lower === "z") return event.shiftKey ? "redo" : "undo";
    if (lower === "y" && event.ctrlKey && !event.shiftKey) return "redo";
    return;
  }
  if (event.altKey) return;
  if (arrows[key]) return event.shiftKey || scrolls ? undefined : arrows[key];
  if (key === "+" || key === "=") return "zoom-in";
  if (event.shiftKey && key !== "?") return;
  if (key === "-") return "zoom-out";
  if (key === "0") return "reset";
  if (key === "/") return "search";
  if (key === "?") return "help";
  if (key === "Backspace") return "back";
  return letters[key.toLowerCase()];
}
