import { createHash } from "node:crypto";
import type { S3Sender } from "../lib/storage/s3";

type Stored = { bytes: Uint8Array; etag: string; modified: Date; type?: string };

const fail = (name: string, code: number) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: code } });

/** A bucket in memory that answers the S3 commands the storage uses, with conditional headers, ETags, delimiters and paging. */
export function createFakeS3(pageSize = 3) {
  const objects = new Map<string, Stored>();
  const calls: { command: string; input: Record<string, any> }[] = [];
  let clock = 1_700_000_000_000;

  const send: S3Sender["send"] = async (command) => {
    const name = command.constructor.name as string;
    const input = command.input as Record<string, any>;
    calls.push({ command: name, input });
    const found = objects.get(input.Key);
    switch (name) {
      case "PutObjectCommand": {
        if (input.IfNoneMatch === "*" && found) throw fail("PreconditionFailed", 412);
        if (input.IfMatch !== undefined && found?.etag !== input.IfMatch) throw fail("PreconditionFailed", 412);
        const bytes = Uint8Array.from(input.Body);
        const etag = `"${createHash("md5").update(bytes).digest("hex")}"`;
        objects.set(input.Key, { bytes, etag, modified: new Date(clock += 1000), type: input.ContentType });
        return { ETag: etag };
      }
      case "GetObjectCommand": {
        if (!found) throw fail("NoSuchKey", 404);
        if (input.IfNoneMatch === found.etag) throw fail("NotModified", 304);
        return { ETag: found.etag, Body: { transformToByteArray: async () => Uint8Array.from(found.bytes) } };
      }
      case "HeadObjectCommand":
        if (!found) throw fail("NotFound", 404);
        return { ETag: found.etag, ContentLength: found.bytes.length, LastModified: found.modified };
      case "DeleteObjectCommand":
        objects.delete(input.Key);
        return {};
      case "DeleteObjectsCommand":
        for (const { Key } of input.Delete.Objects) objects.delete(Key);
        return {};
      case "ListObjectsV2Command": {
        const keys = [...objects.keys()].filter((key) => key.startsWith(input.Prefix ?? "")).sort();
        const contents: Record<string, unknown>[] = [];
        const folders = new Set<string>();
        for (const key of keys) {
          const rest = key.slice((input.Prefix ?? "").length);
          const cut = input.Delimiter ? rest.indexOf(input.Delimiter) : -1;
          if (cut < 0) contents.push({ Key: key, Size: objects.get(key)!.bytes.length, LastModified: objects.get(key)!.modified });
          else folders.add(`${input.Prefix ?? ""}${rest.slice(0, cut + 1)}`);
        }
        // Files and folders count together in one sorted run, so pages can cut between them.
        const all = [...contents.map((item) => ({ at: item.Key as string, item })), ...[...folders].map((at) => ({ at, item: at }))].sort((a, b) => a.at < b.at ? -1 : 1);
        const start = input.ContinuationToken ? all.findIndex(({ at }) => at > input.ContinuationToken) : 0;
        const page = all.slice(start < 0 ? all.length : start, (start < 0 ? all.length : start) + Math.min(pageSize, input.MaxKeys ?? pageSize));
        const more = start >= 0 && start + page.length < all.length;
        return {
          Contents: page.filter(({ item }) => typeof item !== "string").map(({ item }) => item),
          CommonPrefixes: page.filter(({ item }) => typeof item === "string").map(({ at }) => ({ Prefix: at })),
          KeyCount: page.length, IsTruncated: more, NextContinuationToken: more ? page[page.length - 1].at : undefined,
        };
      }
    }
    throw new Error(`The fake bucket cannot answer ${name}.`);
  };

  return { send, objects, calls, count: (command: string) => calls.filter((call) => call.command === command).length };
}
