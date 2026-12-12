import type { ComponentType } from "react";
import { BoxIcon, RoadIcon, SelectIcon } from "./icons";

export type Tool = "select" | "box" | "road";
const tools: { tool: Tool; label: string; Icon: ComponentType }[] = [
  { tool: "select", label: "Select", Icon: SelectIcon },
  { tool: "box", label: "Box select", Icon: BoxIcon },
  { tool: "road", label: "Road", Icon: RoadIcon },
];

/** The tools along the map's left edge: only where the map can be edited. */
export function ToolRail({ tool, onTool, road, disabled }: { tool: Tool; onTool: (tool: Tool) => void; road: boolean; disabled: boolean }) {
  return (
    <div className="map-rail" role="toolbar" aria-label="Map tools" aria-orientation="vertical">
      {tools.filter((entry) => entry.tool !== "road" || road).map(({ tool: id, label, Icon }) => (
        <button key={id} type="button" className="map-tool" data-tip={label} aria-label={label} aria-pressed={tool === id} disabled={disabled} onClick={() => onTool(id)}>
          <Icon />
        </button>
      ))}
    </div>
  );
}
