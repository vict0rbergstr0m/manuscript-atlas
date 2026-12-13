/** The nearest place at or above `id` that has a city view of its own, for whatever `canOpen` accepts. */
export function cityOf<P extends { id: string; parentId?: string }>(byId: Map<string, P>, id: string, canOpen: (place: P) => boolean): P | undefined {
  for (let at = byId.get(id), guard = 0; at && guard < 50; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) if (canOpen(at)) return at;
}
