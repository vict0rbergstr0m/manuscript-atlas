"use client";

import { useState } from "react";
import { CharacterMap } from "../character-map";
import type { MapEditor, MapModel } from "../map-data";

export function MapView({ model, editor, initialChapter, highlightedPlace }: {
  model: MapModel;
  editor?: MapEditor;
  initialChapter?: string;
  highlightedPlace?: string;
}) {
  const [chapterId, setChapter] = useState(initialChapter);
  return <CharacterMap model={model} editor={editor} chapterId={chapterId} highlightedPlace={highlightedPlace} onChapterChange={setChapter} />;
}
