import { afterEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ host: "atlas.example.com" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: request.host }) }));

import { hostAllowed, isLocalHost } from "../lib/local-host";

afterEach(() => vi.unstubAllEnvs());

describe("which hosts may run updates", () => {
  it("accepts only a local address with files on the disk", async () => {
    request.host = "atlas.example.com";
    expect(await isLocalHost()).toBe(false);
    expect(await hostAllowed()).toBe(false);
    request.host = "127.0.0.1:3006";
    expect(await hostAllowed()).toBe(true);
  });

  it("skips the check with files in a bucket, where the login protects the actions", async () => {
    vi.stubEnv("ATLAS_STORAGE", "s3");
    request.host = "atlas.example.com";
    expect(await isLocalHost()).toBe(false);
    expect(await hostAllowed()).toBe(true);
  });
});
