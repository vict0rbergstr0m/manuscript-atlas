import { createHash } from "node:crypto";
import {
  DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from "@aws-sdk/client-s3";
import { checkKey, WriteConflict, type Entry, type Storage, type Version, type WriteOptions } from "./types";

export type S3Settings = {
  endpoint: string;
  region?: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** The folder inside the bucket that is the storage root, like `Reverence book`. Empty is the bucket itself. */
  prefix?: string;
  forcePathStyle?: boolean;
};

/** The one method of the SDK client that is used, so tests can pass a fake bucket. */
export type S3Sender = { send(command: any): Promise<any> };

/**
 * How long reads and lists are served without asking the bucket. This process forgets its own writes at once, so the wait only
 * shows for changes made elsewhere (the author's laptop syncing). Ten seconds keeps page loads off the network; set
 * ATLAS_S3_CACHE_MS to change it (0 asks every time).
 */
function defaultCacheMs(env: Record<string, string | undefined> = process.env) {
  const value = Number(env.ATLAS_S3_CACHE_MS);
  return env.ATLAS_S3_CACHE_MS?.trim() && Number.isFinite(value) && value >= 0 ? value : 10_000;
}

export type S3Options = {
  /** How long a read or list is served without asking the bucket again. */
  ttl?: number;
  /** The most bytes of file contents kept in memory. */
  maxBytes?: number;
  now?: () => number;
};

const variables = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

/** The settings from the environment. Names the variables that are missing, never their values. */
export function s3SettingsFromEnv(env: Record<string, string | undefined> = process.env): S3Settings {
  const missing = variables.filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`ATLAS_STORAGE=s3 needs ${missing.join(", ")}.`);
  const [endpoint, bucket, accessKeyId, secretAccessKey] = variables.map((name) => env[name]!.trim());
  return { endpoint, bucket, accessKeyId, secretAccessKey, region: env.S3_REGION?.trim() || undefined, prefix: env.ATLAS_ROOT };
}

const types: Record<string, string> = {
  json: "application/json", md: "text/plain", txt: "text/plain",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
};
const contentType = (key: string, text: boolean) => types[key.slice(key.lastIndexOf(".") + 1).toLowerCase()] ?? (text ? "text/plain" : "application/octet-stream");

const status = (error: unknown) => (error as { $metadata?: { httpStatusCode?: number } } | undefined)?.$metadata?.httpStatusCode;
const named = (error: unknown, ...names: string[]) => names.includes((error as Error | undefined)?.name ?? "");
const missing = (error: unknown) => status(error) === 404 || named(error, "NoSuchKey", "NotFound");
const unchanged = (error: unknown) => status(error) === 304 || named(error, "NotModified");
const refused = (error: unknown) => [409, 412].includes(status(error) ?? 0) || named(error, "PreconditionFailed", "ConditionalRequestConflict");

const quote = (version: Version) => `"${version}"`;
const unquote = (etag: string | undefined) => etag?.replace(/^W\//, "").replace(/^"|"$/g, "");
const marker = ".keep";
const byKey = (a: Entry, b: Entry) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

type Cached = { version: Version; bytes: Uint8Array; checked: number };

/**
 * An S3-compatible bucket (Cloudflare R2). Keys live under `prefix`; the version is the ETag without its quotes.
 * Reads are cached by ETag and lists briefly, and the cache forgets what this process writes.
 */
export function createS3Storage(settings: S3Settings, client?: S3Sender, { ttl = defaultCacheMs(), maxBytes = 50_000_000, now = Date.now }: S3Options = {}): Storage {
  const { bucket } = settings;
  const folder = (settings.prefix ?? "").split("/").filter(Boolean).join("/");
  if (folder) checkKey(folder);
  const root = folder && `${folder}/`;
  const s3: S3Sender = client ?? new S3Client({
    endpoint: settings.endpoint, region: settings.region ?? "auto", forcePathStyle: settings.forcePathStyle ?? true,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    // R2 does not take the SDK's default checksum headers.
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  const object = (key: string) => root + checkKey(key);
  const inside = (name: string) => name.slice(root.length);

  // The read cache: least recently used first, bounded by the bytes held.
  const blobs = new Map<string, Cached>();
  let held = 0;
  const forget = (key: string) => {
    const old = blobs.get(key);
    if (old) held -= old.bytes.length;
    blobs.delete(key);
  };
  const remember = (key: string, entry: Cached) => {
    forget(key);
    if (entry.bytes.length > maxBytes) return;
    blobs.set(key, entry);
    held += entry.bytes.length;
    for (const [oldest] of blobs) {
      if (held <= maxBytes) break;
      forget(oldest);
    }
  };
  const lists = new Map<string, { entries: Entry[]; checked: number }>();
  const related = (a: string, b: string) => a === "" || b === "" || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
  /** After a write or removal at `key`, drops what may have changed. */
  const changed = (key: string, subtree = false) => {
    if (subtree) for (const name of [...blobs.keys()]) if (name === key || name.startsWith(`${key}/`)) forget(name);
    forget(key);
    for (const name of lists.keys()) if (related(name.slice(0, name.lastIndexOf("|")), key)) lists.delete(name);
  };

  async function load(key: string) {
    const name = object(key);
    const cached = blobs.get(key);
    if (cached && now() - cached.checked < ttl) {
      remember(key, cached);
      return { bytes: cached.bytes, version: cached.version };
    }
    try {
      const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: name, ...(cached && { IfNoneMatch: quote(cached.version) }) }));
      const bytes: Uint8Array = await response.Body.transformToByteArray();
      const version = unquote(response.ETag) ?? createHash("md5").update(bytes).digest("hex");
      remember(key, { version, bytes, checked: now() });
      return { bytes, version };
    } catch (error) {
      if (cached && unchanged(error)) {
        remember(key, { ...cached, checked: now() });
        return { bytes: cached.bytes, version: cached.version };
      }
      forget(key);
      if (missing(error)) return null;
      throw error;
    }
  }

  async function put(key: string, contents: Uint8Array | string, { expected }: WriteOptions = {}): Promise<Version> {
    const name = object(key);
    const bytes = typeof contents === "string" ? Buffer.from(contents, "utf8") : contents;
    try {
      const response = await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: name, Body: bytes, ContentType: contentType(key, typeof contents === "string"),
        ...(expected === "absent" ? { IfNoneMatch: "*" } : expected !== undefined ? { IfMatch: quote(expected) } : {}),
      }));
      return unquote(response.ETag) ?? createHash("md5").update(bytes).digest("hex");
    } catch (error) {
      // Asking for a version of a file that is gone fails as missing, not as a refused condition.
      if (refused(error) || (expected && expected !== "absent" && missing(error))) {
        throw new WriteConflict(`${key.slice(key.lastIndexOf("/") + 1)} changed while saving.`);
      }
      throw error;
    } finally {
      changed(key);
    }
  }

  /** Every object under a prefix, as the bucket lists them, paging as needed. */
  async function* pages(prefix: string, delimiter?: string, limit?: number) {
    let token: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({
        Bucket: bucket, Prefix: prefix, ContinuationToken: token, ...(delimiter && { Delimiter: delimiter }), ...(limit && { MaxKeys: limit }),
      }));
      yield page;
      token = page.IsTruncated && !limit ? page.NextContinuationToken : undefined;
    } while (token);
  }

  const hasChildren = async (key: string) => {
    for await (const page of pages(`${object(key)}/`, undefined, 1)) return (page.Contents?.length ?? 0) + (page.CommonPrefixes?.length ?? 0) > 0;
    return false;
  };

  async function stat(key: string): Promise<Entry | null> {
    if (key === "") return { key, kind: "folder" };
    try {
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: object(key) }));
      return { key, kind: "file", size: head.ContentLength, modified: head.LastModified?.getTime() };
    } catch (error) {
      if (!missing(error)) throw error;
    }
    return (await hasChildren(key)) ? { key, kind: "folder" } : null;
  }

  async function list(prefix: string, { recursive = false } = {}): Promise<Entry[]> {
    checkKey(prefix, { root: true });
    const name = `${root}${prefix && `${prefix}/`}`;
    const id = `${prefix}|${recursive}`;
    const cached = lists.get(id);
    if (cached && now() - cached.checked < ttl) return cached.entries.map((entry) => ({ ...entry }));
    const found: Entry[] = [];
    for await (const page of pages(name, recursive ? undefined : "/")) {
      for (const item of page.Contents ?? []) {
        const key = inside(item.Key as string);
        if (key.endsWith("/") || key.endsWith(`/${marker}`) || key === marker) continue;
        found.push({ key, kind: "file", size: item.Size, modified: item.LastModified?.getTime() });
      }
      for (const { Prefix } of page.CommonPrefixes ?? []) found.push({ key: inside(Prefix as string).replace(/\/$/, ""), kind: "folder" });
    }
    found.sort(byKey);
    lists.set(id, { entries: found, checked: now() });
    if (lists.size > 200) lists.delete(lists.keys().next().value as string);
    return found.map((entry) => ({ ...entry }));
  }

  async function remove(key: string, { recursive = false } = {}) {
    const name = object(key);
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: name }));
      if (!recursive) return;
      let batch: { Key: string }[] = [];
      const flush = async () => {
        if (!batch.length) return;
        const response = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch, Quiet: true } }));
        if (response.Errors?.length) throw new Error(`Could not remove ${response.Errors[0].Key}: ${response.Errors[0].Message ?? response.Errors[0].Code}.`);
        batch = [];
      };
      for await (const page of pages(`${name}/`)) {
        for (const { Key } of page.Contents ?? []) {
          batch.push({ Key: Key as string });
          if (batch.length === 1000) await flush();
        }
        await flush();
      }
    } finally {
      changed(key, recursive);
    }
  }

  return {
    async read(key) {
      const loaded = await load(key);
      return loaded && { text: Buffer.from(loaded.bytes).toString("utf8"), version: loaded.version };
    },
    async readBytes(key) {
      const loaded = await load(key);
      return loaded && { bytes: loaded.bytes.slice(), version: loaded.version };
    },
    write: put,
    writeBytes: put,
    stat,
    async exists(key) {
      return (await stat(key)) !== null;
    },
    list,
    remove,
    /** A bucket has no folders, so the claim is a `.keep` placeholder, unless something already lives there. */
    async makeFolder(key) {
      if (await hasChildren(key)) return false;
      try {
        await put(`${key}/${marker}`, "", { expected: "absent" });
        return true;
      } catch (error) {
        if (error instanceof WriteConflict) return false;
        throw error;
      }
    },
    /** There are no links in a bucket, so a key is its own canonical form. */
    async realKey(key) {
      return (await stat(key)) ? key : null;
    },
  };
}
