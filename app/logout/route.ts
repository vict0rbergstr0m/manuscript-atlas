import { isSameOrigin } from "../../lib/edit-request";
import { sessionCookie } from "../../lib/auth";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response("Open the atlas on this site to sign out.", { status: 403 });
  return new Response(null, {
    status: 303,
    headers: { Location: "/login", "Set-Cookie": `${sessionCookie}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict` },
  });
}
