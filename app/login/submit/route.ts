import { setTimeout as wait } from "node:timers/promises";
import { loginConfig, cookieOptions, safeNext, sessionCookie, signSession, verifyPassword } from "../../../lib/auth";
import { clientAddress, loginLimiter } from "../../../lib/login-limit";
import { isSameOrigin } from "../../../lib/edit-request";

const failureDelay = 400;

function back(error: string | undefined, next: string, cookie?: string, options?: ReturnType<typeof cookieOptions>) {
  const query = new URLSearchParams();
  if (error) query.set("error", error);
  if (next !== "/") query.set("next", next);
  const headers = new Headers({ Location: error ? `/login?${query}` : next });
  if (cookie && options) {
    headers.append("Set-Cookie", `${sessionCookie}=${cookie}; Path=${options.path}; Max-Age=${options.maxAge}; HttpOnly; SameSite=Strict${options.secure ? "; Secure" : ""}`);
  }
  return new Response(null, { status: 303, headers });
}

export async function POST(request: Request) {
  const config = loginConfig();
  const form = await request.formData().catch(() => null);
  const next = safeNext(form?.get("next"));
  if (!config.enabled) return back(undefined, next);
  if (!isSameOrigin(request)) return new Response("Open the login page on this site.", { status: 403 });

  const client = clientAddress(request);
  const password = form?.get("password");
  if (loginLimiter.limited(client)) {
    await wait(failureDelay);
    return back("limit", next);
  }
  if (typeof password === "string" && password.length <= 1024 && await verifyPassword(password, config.hash)) {
    loginLimiter.succeed(client);
    const protocol = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
    return back(undefined, next, signSession(config.secret), cookieOptions(request.headers.get("host"), protocol));
  }
  loginLimiter.fail(client);
  await wait(failureDelay);
  return back("wrong", next);
}
