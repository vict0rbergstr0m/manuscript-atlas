import type { Metadata } from "next";
import { safeNext } from "../../lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

const messages: Record<string, string> = {
  wrong: "That password is not right.",
  limit: "Too many tries. Wait a few minutes and try again.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  const message = typeof error === "string" ? messages[error] : undefined;

  return (
    <section className="panel" style={{ maxWidth: "26rem", margin: "3rem auto" }}>
      <h1>Sign in</h1>
      <form method="post" action="/login/submit" className="fields">
        <input type="hidden" name="next" value={safeNext(next)} />
        <label>
          Password
          <input type="password" name="password" autoComplete="current-password" autoFocus required />
        </label>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="form-footer"><button type="submit">Sign in</button></div>
      </form>
    </section>
  );
}
