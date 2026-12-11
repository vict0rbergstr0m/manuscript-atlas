import Link from "next/link";

export function Unavailable({ reason }: { reason: "upgrade" | "demo" }) {
  return (
    <section className="panel">
      {reason === "upgrade" ? (
        <p>AI runs need the upgraded layout, which keeps your edits apart from the AI’s analysis. <Link href="/upgrade">Upgrade this project</Link> first.</p>
      ) : (
        <p>The bundled demo has no AI runs. <Link href="/setup">Start a project</Link> or <Link href="/manuscripts">open one</Link>.</p>
      )}
    </section>
  );
}
