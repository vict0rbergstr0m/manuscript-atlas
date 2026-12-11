import "server-only";
import { headers } from "next/headers";

/**
 * Actions that read or write chosen files answer only to a local address. This stops another website
 * from reaching them through a host name that points at this computer.
 */
export async function isLocalHost() {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test((await headers()).get("host") ?? "");
}
