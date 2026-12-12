import "server-only";
import { headers } from "next/headers";
import { remoteStorage } from "./storage";

/**
 * Actions that read or write chosen files answer only to a local address. This stops another website
 * from reaching them through a host name that points at this computer.
 */
export async function isLocalHost() {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test((await headers()).get("host") ?? "");
}

/** Whether this request may use actions that read or write chosen files: a local address, or any with files in a bucket, where the login protects them. */
export async function hostAllowed() {
  return remoteStorage() || await isLocalHost();
}
