import "server-only";
import type { ManuscriptChange } from "./manuscript-edits";
import { editBlobs, editFeatures, moveRoads, replaceBlobs, setAutomaticRoads, setDistrictTint, setDistrictType, setDistrictWall, setOnWall, setSettlementSettings, setWallShape, type FeatureEdit } from "./map-features";
import { buildPlaces } from "./places";
import { applyRecordEdit, ManuscriptEditError, setPlaceDescription, type Layers } from "./record-edits";
import { categoryId } from "./schema/layers";
import { mappedPlaceId } from "./schema/place-names";
import type { MapBlob } from "./schema/map";
import { sameValue } from "./schema/merge";
import { applyPlan, planOf } from "./schema/settlement";

export { ManuscriptEditError };

function override({ author }: Layers, key: string, field: string, value: unknown, aiWas: unknown) {
  author.overrides ??= {};
  author.overrides[key] = { ...author.overrides[key], [field]: { value, aiWas: aiWas ?? null } };
}

function placeLocation(layers: Layers, change: Extract<ManuscriptChange, { kind: "location" | "place" }>) {
  // The parent goes first: it may promote the place to a location, which the position then finds.
  if (change.parentId) applyRecordEdit(layers, { type: "set", key: `place:${change.kind === "place" ? change.id : mappedPlaceId(change.id)}`, values: { parentId: change.parentId } });
  const { view, analysis, author } = layers;
  const entry = change.kind === "place" ? buildPlaces(view).places.get(change.id) : undefined;
  const locationId = change.kind === "location" ? change.id : entry?.mapLocationId;
  const existing = view.map?.locations.find(({ id }) => id === locationId);
  if (!existing && !(entry && !locationId)) throw new ManuscriptEditError("This place is no longer in the project.");

  const id = existing?.id ?? entry!.id;
  const { x, y } = change;
  const added = author.added?.locations?.find((location) => location.id === id);
  if (added) {
    Object.assign(added, { x, y });
    if (existing?.hidden) added.hidden = false;
  } else {
    author.map ??= { locations: [] };
    const pin = author.map.locations.find((location) => location.id === id);
    if (pin) Object.assign(pin, { x, y, ...(existing?.hidden ? { hidden: false } : {}) });
    else author.map.locations.push({ id, name: existing?.name ?? entry!.name, x, y, ...(existing?.hidden ? { hidden: false } : {}) });
  }
  const edits = author.overrides?.[`location:${id}`];
  if (edits) {
    delete edits.x;
    delete edits.y;
  }

  for (const scene of entry?.scenes ?? []) {
    if (scene.locationId) continue;
    override(layers, `scene:${scene.id}`, "locationId", id, analysis.scenes.find((other) => other.id === scene.id)?.locationId);
  }
}

/** The author's map entry for a location, made when there is none. Only a map entry that is the author's own can hold a position or reach. */
function ownLocation(layers: Layers, placeId: string) {
  const { view, author } = layers;
  const id = buildPlaces(view).places.get(placeId)?.mapLocationId;
  const location = view.map?.locations.find((entry) => entry.id === id);
  if (!location) throw new ManuscriptEditError("This place is not on the map yet.");
  const added = author.added.locations.find((entry) => entry.id === location.id);
  if (added) return added as Record<string, unknown>;
  author.map ??= { locations: [] };
  let pin = author.map.locations.find((entry) => entry.id === location.id);
  if (!pin) author.map.locations.push(pin = { id: location.id, name: location.name, x: location.x, y: location.y, hidden: location.hidden });
  return pin as Record<string, unknown>;
}

function unplace(layers: Layers, id: string, hidden = true) {
  const own = ownLocation(layers, id);
  delete own.x;
  delete own.y;
  if (hidden) own.hidden = true;
  // Not marked as removed: it goes back to what the analysis says, which may itself be hidden.
  else if (layers.analysis.map?.locations.find((entry) => entry.id === own.id)?.hidden) own.hidden = false;
  else delete own.hidden;
  const edits = layers.author.overrides?.[`location:${own.id}`];
  if (edits) {
    delete edits.x;
    delete edits.y;
  }
  // A pin that says nothing more than its name only came of placing the place, so it goes with the placing.
  const pins = layers.author.map?.locations;
  const at = pins?.findIndex((pin) => pin.id === own.id) ?? -1;
  if (!hidden && pins && at >= 0 && Object.entries(pins[at]).every(([key, value]) => key === "id" || key === "name" || value === undefined)) pins.splice(at, 1);
}

function setReach(layers: Layers, id: string, reach: number | null) {
  const own = ownLocation(layers, id);
  if (reach === null) delete own.reach;
  else own.reach = reach;
}

/** The author's list replaces the whole list below it, so a list the author emptied stays as [] while the analysis has blobs of its own. */
function setBlobs(layers: Layers, id: string, edit: Extract<ManuscriptChange, { kind: "blob" }>["edit"]) {
  const own = ownLocation(layers, id), current = layers.view.map?.locations.find((entry) => entry.id === own.id)?.blobs;
  setBlobList(layers, id, editBlobs(current, edit));
}

function setBlobList(layers: Layers, id: string, list: MapBlob[]) {
  const own = ownLocation(layers, id), blobs = replaceBlobs(list);
  if (blobs.length || layers.analysis.map?.locations.find((entry) => entry.id === own.id)?.blobs?.length) own.blobs = blobs;
  else delete own.blobs;
}

function setMapSettings({ author }: Layers, { seed, widthKm, heightKm }: Extract<ManuscriptChange, { kind: "map-settings" }>) {
  author.map ??= { locations: [] };
  const map = author.map;
  for (const [key, value] of Object.entries({ seed, widthKm, heightKm }) as ["seed" | "widthKm" | "heightKm", number | null | undefined][]) {
    if (value === null) delete map[key];
    else if (value !== undefined) map[key] = value;
  }
}

/** Unnamed features and roads live in the author's map. Returns the ID of what was added, or of the new location's page. */
function editMapFeatures(layers: Layers, edit: FeatureEdit) {
  const { view, analysis, author } = layers;
  author.map ??= { locations: [] };
  const own = author.map.features ??= [], known = view.map?.features ?? [];
  const context = { own, known, places: (view.map?.locations ?? []).map(({ id }) => id), master: new Set(analysis.map?.features?.map(({ id }) => id)), removed: author.removed };
  if (edit.action !== "promote") return editFeatures(context, edit);

  const feature = known.find(({ id }) => id === edit.id);
  if (!feature || feature.type === "road") throw new ManuscriptEditError("That is no longer on the map.");
  // Nothing is written unless all of this succeeds, so a refused name leaves everything as it was.
  const placeId = applyRecordEdit(layers, { type: "add", kind: "location", values: { name: edit.name, type: feature.type } })!;
  const locationId = layers.author.added.locations.at(-1)!.id;
  placeLocation(layers, { kind: "place", id: placeId, x: feature.x, y: feature.y });
  if (feature.reach !== undefined) setReach(layers, placeId, feature.reach);
  const added = layers.author.added.locations.at(-1)!;
  if (feature.population !== undefined) added.population = feature.population;
  if (feature.density !== undefined) added.density = feature.density;
  Object.assign(added, planOf(feature));
  if (feature.autoRoads !== undefined) added.autoRoads = feature.autoRoads;
  if (feature.blobs?.length) added.blobs = structuredClone(feature.blobs);
  editFeatures(context, { action: "remove", id: edit.id });
  moveRoads(context, edit.id, locationId);
  return placeId;
}

function organizePlot(layers: Layers, change: Extract<ManuscriptChange, { kind: "plot" }>) {
  const { view, analysis, setup } = layers;
  const plot = view.plotlines.find(({ id }) => id === change.id);
  if (!plot) throw new ManuscriptEditError("This plotline is no longer in the project.");
  const known = new Set(view.characters.map(({ id }) => id));
  if (change.characterIds.some((id) => !known.has(id))) {
    throw new ManuscriptEditError("One of the selected characters is no longer in the project.");
  }
  const original = analysis.plotlines.find(({ id }) => id === change.id);
  const key = `plot:${plot.id}`;
  // A plotline you added has no AI value behind it, so it is changed directly.
  const own = layers.author.added?.plotlines?.find(({ id }) => id === change.id) as Record<string, unknown> | undefined;
  const set = (field: string, value: unknown, aiWas: unknown) => {
    if (!own) override(layers, key, field, value, aiWas);
    else if (value === null) delete own[field];
    else own[field] = value;
  };

  // Only changed fields become yours, so the AI can still update the others.
  const wanted = change.category.toLowerCase();
  if (wanted !== (plot.category ?? "").toLowerCase()) {
    let value: string | null = null;
    if (wanted) {
      setup.categories ??= [];
      let category = setup.categories.find(({ name }) => name.trim().toLowerCase() === wanted);
      if (!category) {
        category = { id: categoryId(change.category, setup.categories.map(({ id }) => id)), name: change.category, description: "" };
        setup.categories.push(category);
      }
      value = category.id;
    }
    set("category", value, original?.category);
  }
  const characterIds = [...new Set(change.characterIds)];
  if (!sameValue([...characterIds].sort(), [...plot.characterIds ?? []].sort())) {
    set("characterIds", characterIds.length ? characterIds : null, original?.characterIds);
  }
}

function updateWords({ author }: Layers, { list, word, remove }: Extract<ManuscriptChange, { kind: "words" }>) {
  const field = list === "watch" ? "watchWords" : "ignoredWords";
  const same = (entry: string) => entry.toLowerCase().replace(/’/g, "'");
  const others = (author[field] ?? []).filter((entry) => same(entry) !== same(word));
  author[field] = remove ? others : [...others, word];
}

/** Colour and portrait. A removed portrait's file stays in the folder. */
function updateLook({ view, author }: Layers, change: { id: string; color?: string | null; portrait?: string | null }) {
  if (!view.characters.some(({ id }) => id === change.id)) throw new ManuscriptEditError("This character is no longer in the project.");
  const look = { ...author.looks?.[change.id] };
  for (const field of ["color", "portrait"] as const) {
    const value = change[field];
    if (value) look[field] = value;
    else if (value === null) delete look[field];
  }
  author.looks = { ...author.looks, [change.id]: look };
  if (!Object.keys(look).length) delete author.looks[change.id];
}

/** Records a UI edit in the author's own files. */
export function applyAuthorEdit(layers: Layers, change:
  Exclude<ManuscriptChange, { kind: "portrait" | "look" | "batch" }>
  | { kind: "look"; id: string; color?: string | null; portrait?: string | null }) {
  if (change.kind === "words") updateWords(layers, change);
  else if (change.kind === "look") updateLook(layers, change);
  else if (change.kind === "finding") {
    const status = { ...layers.author.findingStatus };
    if (change.record) status[change.id] = change.record;
    else delete status[change.id];
    layers.author.findingStatus = status;
  }
  else if (change.kind === "plot") organizePlot(layers, change);
  else if (change.kind === "place-description") {
    setPlaceDescription(layers, change.id, change.description, change.visibleFromChapterId);
  } else if (change.kind === "record") return applyRecordEdit(layers, change.action);
  else if (change.kind === "unplace") unplace(layers, change.id, change.hidden);
  else if (change.kind === "parent") {
    applyRecordEdit(layers, { type: "set", key: `place:${change.id}`, values: { parentId: change.parentId } });
  }
  else if (change.kind === "reach") setReach(layers, change.id, change.reach);
  else if (change.kind === "auto-roads") {
    const own = ownLocation(layers, change.id);
    const current = layers.view.map?.locations.find((entry) => entry.id === own.id);
    setAutomaticRoads({ ...current }, change.autoRoads);
    own.autoRoads = change.autoRoads;
  }
  else if (change.kind === "district-wall") {
    const own = ownLocation(layers, change.id);
    const current = layers.view.map?.locations.find((entry) => entry.id === own.id);
    setDistrictWall({ ...current }, change.walled);
    own.walled = change.walled;
  }
  else if (change.kind === "wall-shape") {
    const own = ownLocation(layers, change.id);
    const current = { ...layers.view.map?.locations.find((entry) => entry.id === own.id) };
    setWallShape(current, change.shape);
    // The author's own entry overrides the analysis's: a 0 stays where the analysis has a wall shape to undo.
    const analysed = layers.analysis.map?.locations.find((entry) => entry.id === own.id)?.wallShape !== undefined;
    if (current.wallShape !== undefined) own.wallShape = current.wallShape;
    else if (analysed) own.wallShape = 0;
    else delete own.wallShape;
  }
  else if (change.kind === "district-tint") {
    const own = ownLocation(layers, change.id);
    const current = { ...layers.view.map?.locations.find((entry) => entry.id === own.id) };
    setDistrictTint(current, change.tint);
    if (current.tint !== undefined) own.tint = current.tint;
    else delete own.tint;
  }
  else if (change.kind === "district-type") {
    const own = ownLocation(layers, change.id);
    const current = { ...layers.view.map?.locations.find((entry) => entry.id === own.id) };
    setDistrictType(current, change);
    if (current.quarter !== undefined) own.quarter = current.quarter; else delete own.quarter;
    if (current.ruined !== undefined) own.ruined = current.ruined; else delete own.ruined;
  }
  else if (change.kind === "on-wall") {
    const own = ownLocation(layers, change.id);
    const current = { ...layers.view.map?.locations.find((entry) => entry.id === own.id) };
    setOnWall(current, change.onWall);
    if (change.onWall) own.onWall = true;
    else if (layers.analysis.map?.locations.find((entry) => entry.id === own.id)?.onWall) own.onWall = false;
    else delete own.onWall;
  }
  else if (change.kind === "settlement") {
    const own = ownLocation(layers, change.id);
    const current = layers.view.map?.locations.find((entry) => entry.id === own.id);
    setSettlementSettings({ ...current }, change.settings);
    if (change.settings.population !== undefined) {
      if (change.settings.population === null) {
        delete own.population;
        applyRecordEdit(layers, { type: "revert", key: `place:${change.id}`, field: "population" });
      } else applyRecordEdit(layers, { type: "set", key: `place:${change.id}`, values: { population: change.settings.population } });
    }
    if (change.settings.density !== undefined) own.density = change.settings.density;
    applyPlan(own as Record<string, unknown>, change.settings);
  }
  else if (change.kind === "blob") setBlobs(layers, change.id, change.edit);
  else if (change.kind === "blobs") setBlobList(layers, change.id, change.blobs);
  else if (change.kind === "map-settings") setMapSettings(layers, change);
  else if (change.kind === "feature") return editMapFeatures(layers, change.edit);
  else placeLocation(layers, change);
}
