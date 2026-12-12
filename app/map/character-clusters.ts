/** Where character dots stand: one cluster per place, collapsed to stacked coins or fanned into a ring. Offsets are screen px from the place. */
export const DOT = 26;
const GAP = 4;
/** How far above the place icon a collapsed cluster sits, so it does not cover the icon. */
export const LIFT = 28;
/** Coins in a stack overlap by this share of a dot. */
const STACK = 0.6;
/** Dots shown in a collapsed cluster; the rest count in the badge. */
export const STACKED = 3;
/** The camera zoom (the sheet's size over its fit size) from which every cluster is open. */
export const OPEN_ZOOM = 3;

export type Member = { id: string; x: number; y: number; status: string; name: string };
export type Dot<T extends Member> = {
  item: T; cluster: string; offsetX: number; offsetY: number; z: number;
  /** Past the stacked coins of a collapsed cluster: faded out, and to be opened with the cluster. */
  shown: boolean;
  /** One of a collapsed cluster of two or more, which is opened as a whole. */
  folded: boolean;
};
export type Cluster<T extends Member> = {
  id: string; x: number; y: number; items: T[];
  open: boolean;
  /** Collapsed, and with more than one character. */
  collapsed: boolean;
  /** Characters not in the stack, for the `+N` pill. */
  badge: number;
  /** Width of the stacked coins. */
  width: number;
};

export const clusterKey = (x: number, y: number) => `${x},${y}`;

/** Known before last known, then by name. */
const order = (a: Member, b: Member) => Number(a.status === "last-known") - Number(b.status === "last-known") || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);

/** The radius of a ring of n dots with a gap between neighbours; it never comes closer to the place than a single dot would. */
export const ringRadius = (n: number) => Math.max(LIFT, (DOT + GAP) / (2 * Math.sin(Math.PI / n)));

/** Every character's offset, stacking order and visibility, and every cluster's badge. `openId` is the cluster the reader opened; with `zoomed` all of them are open. */
export function layoutClusters<T extends Member>(items: T[], { openId, zoomed = false }: { openId?: string; zoomed?: boolean } = {}) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = clusterKey(item.x, item.y);
    groups.set(key, [...groups.get(key) ?? [], item]);
  }
  const dots: Dot<T>[] = [], clusters: Cluster<T>[] = [];
  for (const [id, group] of groups) {
    const list = [...group].sort(order), n = list.length;
    const open = n > 1 && (zoomed || id === openId), stacked = Math.min(n, STACKED);
    const width = DOT + (stacked - 1) * STACK * DOT;
    clusters.push({ id, x: list[0].x, y: list[0].y, items: list, open, collapsed: n > 1 && !open, badge: Math.max(0, n - STACKED), width });
    list.forEach((item, index) => {
      if (open) {
        const angle = -Math.PI / 2 + 2 * Math.PI * index / n, radius = ringRadius(n);
        dots.push({ item, cluster: id, offsetX: radius * Math.cos(angle), offsetY: radius * Math.sin(angle), z: 1, shown: true, folded: false });
      } else {
        const at = Math.min(index, STACKED - 1);
        dots.push({ item, cluster: id, offsetX: (at - (stacked - 1) / 2) * STACK * DOT, offsetY: -LIFT, z: index < STACKED ? stacked - index : 0, shown: index < STACKED, folded: n > 1 });
      }
    });
  }
  return { dots, clusters, zoomed };
}
