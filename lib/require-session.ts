import "server-only";
import { cookies } from "next/headers";
import { loginConfig, sessionCookie, verifySession } from "./auth";

/** The second check behind the proxy: true when login is off or the cookie is valid. */
export async function signedIn() {
  const config = loginConfig();
  return !config.enabled || verifySession((await cookies()).get(sessionCookie)?.value, config.secret);
}

/** For route handlers: a 401 to return, or nothing when the request may go on. */
export async function requireSession() {
  return await signedIn() ? undefined : Response.json({ error: "Sign in again." }, { status: 401 });
}
