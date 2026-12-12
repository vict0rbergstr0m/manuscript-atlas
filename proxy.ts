import { NextResponse, type NextRequest } from "next/server";
import { AuthConfigError, loginConfig, sessionCookie } from "./lib/auth";
import { decideGate } from "./lib/auth-gate";

/** The proxy needs a full address; behind a proxy that ends TLS, take the public host and protocol from its headers. */
function absolute(request: NextRequest, path: string) {
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || request.nextUrl.protocol.replace(":", "");
  return `${protocol}://${request.headers.get("host") ?? request.nextUrl.host}${path}`;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  try {
    const gate = decideGate({ pathname, search, method: request.method, cookie: request.cookies.get(sessionCookie)?.value });
    const headers = { "X-Robots-Tag": "noindex" };
    if (gate.action === "unauthorized") return Response.json({ error: "Sign in again." }, { status: 401, headers });
    if (gate.action === "redirect") return new Response(null, { status: 307, headers: { ...headers, Location: absolute(request, gate.to) } });
    return NextResponse.next({ headers: loginConfig().enabled ? headers : undefined });
  } catch (error) {
    if (!(error instanceof AuthConfigError)) throw error;
    console.error(error.message);
    return new Response("The login is not set up. Check the server's environment variables.", { status: 500 });
  }
}
