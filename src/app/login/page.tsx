import type { Metadata } from "next";
import { safeNext, wall } from "@/lib/session";
import { isShared } from "@/lib/store";

export const metadata: Metadata = { title: "Log in to InfDiff" };
export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  if (wall() === "unset")
    return (
      <main className="center">
        <h1 className="wordmark">InfDiff</h1>
        <h2>This map is locked</h2>
        <p>No password has been set up yet. The site&apos;s owner needs to add SECRET_KEY in the Vercel project&apos;s environment variables, then redeploy.</p>
      </main>
    );
  return (
    <main>
      <form className="center form login" method="post" action="/api/login">
        <h1 className="wordmark">InfDiff</h1>
        <p className="lead">One map of the links and ideas your team shares. Related ones are connected, with a short reason why.</p>
        <input type="hidden" name="next" value={safeNext(q.next)} />
        <label>
          Password
          <span id="hint" className="optional">One shared password, not your work login.</span>
          <input type="password" name="password" autoComplete="current-password" autoFocus required aria-describedby={q.wrong ? "wrong hint" : "hint"} aria-invalid={q.wrong ? true : undefined} />
        </label>
        {q.wrong && <p id="wrong" className="error" role="alert">That password isn&apos;t right. Check it with whoever sent you this link.</p>}
        <button className="button primary big">Log in</button>
        <p className="meta">Don&apos;t have it? Ask whoever sent you this link.{isShared() ? "" : " This is a demo with sample content. What you add is saved in this browser only."}</p>
      </form>
    </main>
  );
}
