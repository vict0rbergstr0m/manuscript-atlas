import type { ReactNode } from "react";

/** What is selected on the map: its card, the characters at its place, and the items of a box selection. */
export function SelectedTab({ card, cluster, multi }: { card: ReactNode; cluster?: ReactNode; multi?: ReactNode }) {
  return <div className="map-tab-stack">{card}{cluster}{multi}</div>;
}
