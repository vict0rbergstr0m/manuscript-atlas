/** A road's key on the map: the ID of the road the author drew, or for a generated one its two ends in sorted order, which does not change when other places move. */
export function roadKey({ roadId, fromId, toId }: { roadId?: string; fromId: string; toId: string }) {
  return roadId ?? `auto:${[fromId, toId].sort().join(">")}`;
}
