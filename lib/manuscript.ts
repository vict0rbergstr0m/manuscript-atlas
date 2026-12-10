import manuscript from "../data/manuscript.json";

export const { title, sample, chapters, scenes, characters } = manuscript;

export function scenesInChapter(chapterId: string) {
  return scenes.filter((scene) => scene.chapterId === chapterId);
}

export function sceneLocation(sceneId: string) {
  const scene = scenes.find((entry) => entry.id === sceneId);
  if (!scene) return null;

  const chapterNumber = chapters.findIndex((entry) => entry.id === scene.chapterId) + 1;
  const sceneNumber = scenesInChapter(scene.chapterId).findIndex((entry) => entry.id === sceneId) + 1;
  return `Ch. ${chapterNumber}, Sc. ${sceneNumber}`;
}
