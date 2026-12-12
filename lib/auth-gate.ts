import { loginConfig, safeNext, verifySession } from "./auth";

export type Gate = { action: "allow" } | { action: "redirect"; to: string } | { action: "unauthorized" };

/** Open without a session: the login form, sign out, static files and icons. */
const open = /^\/(?:(?:login|logout)(?:\/|$)|_next\/|robots\.txt$|favicon\.ico$|(?:icon|apple-icon)\d*(?:\.\w+)?$)/;
/** Route handlers answer in JSON, so they get a 401 rather than the login page. */
const handlers = /^\/(edit|portrait|map-places|prose-words|prose-findings|prose-authors|place-description|character-network|plot-organization)(\/|$)|^\/chapters\/[^/]+\/glossary\/?$/;

export function decideGate(
  { pathname, search = "", method = "GET", cookie, env = process.env }:
  { pathname: string; search?: string; method?: string; cookie?: string; env?: Record<string, string | undefined> },
): Gate {
  const config = loginConfig(env);
  if (!config.enabled || open.test(pathname) || verifySession(cookie, config.secret)) return { action: "allow" };
  const page = (method === "GET" || method === "HEAD") && !handlers.test(pathname);
  if (!page) return { action: "unauthorized" };
  return { action: "redirect", to: `/login?next=${encodeURIComponent(safeNext(pathname + search))}` };
}
