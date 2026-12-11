import { afterEach, describe, expect, it, vi } from "vitest";
import * as editRequest from "../lib/edit-request";
import { PATCH } from "../app/map-places/route";

const selection = { manuscript: "book", revision: "a".repeat(64) };
const request = (body: object) => new Request("http://localhost/map-places", {
  method: "PATCH",
  headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json" },
  body: JSON.stringify(body),
});

afterEach(() => vi.restoreAllMocks());

describe("map batch requests", () => {
  it("accepts placing land through the existing feature endpoint", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const feature = { action: "add", type: "land", x: 50, y: 50 };
    expect((await PATCH(request({ ...selection, feature }))).status).toBe(200);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining(selection), { kind: "feature", edit: feature });
  });

  it("accepts mixed items with selection only on the outer request", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const response = await PATCH(request({ ...selection, batch: [
      { placeId: "map-quay", unplace: true },
      { placeId: "map-town", x: 25, y: 30, parentId: "map-quay" },
      { feature: { action: "remove", id: "f-one" } },
    ] }));
    expect(response.status).toBe(200);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining(selection), { kind: "batch", changes: [
      { kind: "unplace", id: "map-quay" },
      { kind: "place", id: "map-town", x: 25, y: 30, parentId: "map-quay" },
      { kind: "feature", edit: { action: "remove", id: "f-one" } },
    ] });
  });

  it("still rejects missing outer selection and invalid batch items", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit");
    for (const body of [
      { batch: [{ placeId: "map-quay", unplace: true }] },
      { ...selection, revision: "bad", batch: [{ feature: { action: "remove", id: "f-one" } }] },
      { ...selection, batch: [{ placeId: "map-town", x: 101, y: 30 }] },
    ]) expect((await PATCH(request(body))).status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });
});
