import { describe, expect, it } from "vitest";
import { categoryId } from "../lib/schema/layers";

describe("IDs made from names", () => {
  it("never take the author's \"a-\" prefix, which the run validator refuses", () => {
    expect(categoryId("A Good Night", [])).toBe("good-night");
    expect(categoryId("A a New Life", [])).toBe("new-life");
    expect(categoryId("A Good Night", ["good-night"])).toBe("good-night-2");
    expect(categoryId("Arrival", [])).toBe("arrival");
  });
});
