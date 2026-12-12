import { buildCharacterNetwork } from "../../lib/character-network";
import { activeManuscript } from "../../lib/manuscript";
import { requireSession } from "../../lib/require-session";

export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  const manuscript = await activeManuscript();
  if ("error" in manuscript) return Response.json({ error: manuscript.error }, { status: 404 });
  const network = await buildCharacterNetwork(manuscript.data, manuscript.filename, manuscript.sourcePath);
  return Response.json(network, { headers: { "Cache-Control": "private, no-store" } });
}
