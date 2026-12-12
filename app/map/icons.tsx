import type { ReactNode } from "react";

const icon = (children: ReactNode) => function Icon() {
  return <svg className="map-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
};

export const SelectIcon = icon(<path d="M5 3l14 7-6 2-2 6z" />);
export const BoxIcon = icon(<rect x="4" y="5" width="16" height="14" rx="1" strokeDasharray="3 3" />);
export const RoadIcon = icon(<><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M7.5 16.5C12 13 8 10 12 8s4-1 4.5-0.5" /></>);
export const LayersIcon = icon(<><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>);
export const PanelIcon = icon(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></>);
