import { randomUUID } from "node:crypto";
import { describe } from "vitest";
import { createS3Storage, s3SettingsFromEnv } from "../lib/storage/s3";
import { storageContract } from "./storage-contract";

/** Runs the storage contract against a real bucket. Set ATLAS_S3_SMOKE=1 and the S3_* variables; it uses `atlas-smoke/<random>/` and removes it. */
const enabled = process.env.ATLAS_S3_SMOKE === "1" && ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].every((name) => process.env[name]);

if (enabled) {
  const roots: string[] = [];
  const settings = s3SettingsFromEnv();
  const open = (prefix: string) => createS3Storage({ ...settings, prefix });
  storageContract("S3 bucket", async () => {
    const prefix = `atlas-smoke/${randomUUID()}`;
    roots.push(prefix);
    return open(prefix);
  }, async () => {
    for (const prefix of roots.splice(0)) await open("").remove(prefix, { recursive: true });
  }, { unicodeEquivalent: /\.r2\.cloudflarestorage\.com/.test(settings.endpoint) });
} else {
  describe.skip("S3 bucket storage (set ATLAS_S3_SMOKE=1 and the S3_* variables)", () => {});
}
