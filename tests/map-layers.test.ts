import { describe, expect, it } from "vitest";
import { applyFeatures, applyPlaces, confirmed, editingFeature, notYetSaved, removingFeatures, rolledBack, type Layer } from "../app/map/layers";
import { latestRevision, reaches, rememberRevision } from "../app/use-manuscript-edit";
import type { MapListPlace } from "../app/map-data";
import type { MapFeature } from "../lib/schema/map";

const place = (id: string, extra: object = {}) => ({ id, name: id, href: `/${id}`, ...extra }) as MapListPlace;
const places = [place("a", { x: 1, y: 1 }), place("b")];
const village = (id: string, x: number): MapFeature => ({ id, type: "village", x, y: 0 });
const road: MapFeature = { id: "r", type: "road", fromId: "v1", toId: "v2" };

describe("revision chain", () => {
  it("reaches a revision our own saves made later", () => {
    rememberRevision("r1", "r2");
    rememberRevision("r2", "r3");
    expect(reaches("r1", "r1")).toBe(true);
    expect(reaches("r1", "r3")).toBe(true);
    expect(reaches("r3", "r1")).toBe(false);
    expect(reaches("r1", "elsewhere")).toBe(false);
  });
  it("sends the newest revision when an undo brings back one seen before", () => {
    // drag 1, drag 2, then undo of drag 2: the files are as they were after drag 1 again.
    rememberRevision("u0", "u1");
    rememberRevision("u1", "u2");
    rememberRevision("u2", "u1");
    // A second undo sent from a page still at u2 must name u1, the project as it is now.
    expect(latestRevision("u2")).toBe("u1");
    expect(latestRevision("u0")).toBe("u1");
    expect(latestRevision("elsewhere")).toBe("elsewhere");
    // The page at u1 after the undo has drag 2's undo; a layer made at u2 is in it too.
    expect(reaches("u2", "u1")).toBe(true);
    expect(reaches("c-none", "u1")).toBe(false);
  });
});

describe("optimistic layers", () => {
  it("lays overrides over the places in order, and leaves the list alone when there are none", () => {
    expect(applyPlaces(places, [])).toBe(places);
    const layers: Layer[] = [{ key: 1, places: { b: { x: 5, y: 5 } } }, { key: 2, places: { b: { x: 6 }, a: { hidden: true } } }];
    const list = applyPlaces(places, layers);
    expect(list.find(({ id }) => id === "b")).toMatchObject({ x: 6, y: 5 });
    expect(list.find(({ id }) => id === "a")).toMatchObject({ x: 1, hidden: true });
  });

  it("composes feature changes made by ID, so two edits on their way both show", () => {
    const features = [village("v1", 0), village("v2", 0), road];
    const layers: Layer[] = [
      { key: 1, features: editingFeature("v1", (feature) => ({ ...feature, x: 10 })) },
      { key: 2, features: editingFeature("v2", (feature) => ({ ...feature, x: 20 })) },
    ];
    expect(applyFeatures(features, layers).map((feature) => feature.type === "road" ? 0 : feature.x)).toEqual([10, 20, 0]);
    expect(applyFeatures(features, [])).toBe(features);
    expect(applyFeatures(features, [layers[1]])[0]).toMatchObject({ x: 0 });
  });

  it("removes a feature with the roads that end at it", () => {
    const list = applyFeatures([village("v1", 0), village("v2", 0), road], [{ key: 1, features: removingFeatures(["v1"], true) }]);
    expect(list.map(({ id }) => id)).toEqual(["v2"]);
    expect(removingFeatures(["r"])([village("v1", 0), road]).map(({ id }) => id)).toEqual(["v1"]);
  });

  it("takes back only the edit that failed", () => {
    const layers: Layer[] = [{ key: 1 }, { key: 2 }, { key: 3 }];
    expect(rolledBack(layers, 2).map(({ key }) => key)).toEqual([1, 3]);
  });

  it("keeps a layer until the page has its revision, and always keeps one that is not answered", () => {
    rememberRevision("p1", "p2");
    rememberRevision("p2", "p3");
    const layers = confirmed(confirmed([{ key: 1 }, { key: 2 }, { key: 3 }], 1, "p2"), 2, "p3");
    // the page rendered at p2 has the first edit only
    expect(notYetSaved(layers, "p2", reaches).map(({ key }) => key)).toEqual([2, 3]);
    expect(notYetSaved(layers, "p3", reaches).map(({ key }) => key)).toEqual([3]);
    // an older page than the edit shows it still
    expect(notYetSaved(layers, "p1", reaches).map(({ key }) => key)).toEqual([1, 2, 3]);
    expect(notYetSaved(layers, "p1", reaches)).toBe(layers);
  });
});
