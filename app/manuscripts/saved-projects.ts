export type SavedProject = { id: string; title: string };
const storageKey = "manuscript-atlas.saved-projects";
export const savedProjectsChanged = "atlas-saved-projects-changed";

type ProjectList = { projects: SavedProject[]; imported: boolean };
let session: ProjectList | undefined;
let storageUnavailable = false;

function isProject(entry: unknown): entry is SavedProject {
  if (!entry || typeof entry !== "object") return false;
  const { id, title } = entry as Partial<SavedProject>;
  return typeof id === "string" && /^local-file:[0-9a-f]{64}$/.test(id) && typeof title === "string" && Boolean(title.trim());
}

function readList(): ProjectList {
  if (storageUnavailable && session) return session;
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored) {
      const data = JSON.parse(stored);
      if (Array.isArray(data?.projects)) {
        return { projects: data.projects.filter(isProject), imported: data.imported === true };
      }
    }
  } catch {
    return session ?? { projects: [], imported: false };
  }
  return { projects: [], imported: false };
}

function writeList(list: ProjectList) {
  session = list;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(list));
  } catch {
    storageUnavailable = true;
  }
  window.dispatchEvent(new Event(savedProjectsChanged));
}

export function readSavedProjects() {
  return readList().projects;
}

export function importSavedProjects(previous: SavedProject[]) {
  const { projects, imported } = readList();
  if (imported) return;
  const known = new Set(projects.map(({ id }) => id));
  writeList({ projects: [...projects, ...previous.filter(({ id }) => !known.has(id))], imported: true });
}

export function rememberSavedProject(project: SavedProject) {
  if (!isProject(project)) return;
  const { projects, imported } = readList();
  if (projects[0]?.id === project.id && projects[0].title === project.title) return;
  writeList({ projects: [project, ...projects.filter(({ id }) => id !== project.id)], imported });
}
