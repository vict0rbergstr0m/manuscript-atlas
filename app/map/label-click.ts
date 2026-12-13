/** A press on a map label that is let go in place is a click on its place. */

/** The place a label stands for, from its `data-id`: a gate's note ("gate:<id>") is about a road, not a place. */
export function placeOfLabel(dataId?: string) {
  return dataId && !dataId.startsWith("gate:") ? dataId : undefined;
}

/** How far (px) a press may move and still be a click, and the longest (ms) between the two clicks of a double click. */
export const CLICK_REACH = 5, DOUBLE_MS = 350;

export type Click = { id: string; time: number };
/** What a click on `id` does, given the click before it: it selects the place, and a second one in quick succession also opens it. */
export function labelClick(previous: Click | undefined, id: string, time: number): { open: boolean } {
  return { open: previous?.id === id && time - previous.time <= DOUBLE_MS };
}
