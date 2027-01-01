import type { Metadata } from "next";
import { safeNext, wall } from "@/lib/session";

export const metadata: Metadata = { title: "Log in to InfDiff" };
export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  if (wall() === "unset")
    return (
      <main className="center">
        <h1 className="wordmark">InfDiff</h1>
        <h2>This map is locked</h2>
        <p>No password has been set up yet. The site&apos;s owner needs to add TEAM_PASSCODE in the Vercel project&apos;s environment variables, then redeploy.</p>
      </main>
    );
  return (
    <main>
      <form className="center form" method="post" action="/api/login">
        <h1 className="wordmark">InfDiff</h1>
        <input type="hidden" name="next" value={safeNext(q.next)} />
        <label>
          Password
          <input type="password" name="password" autoComplete="current-password" autoFocus required aria-describedby={q.wrong ? "wrong" : undefined} />
        </label>
        {q.wrong && <p id="wrong" className="error" role="alert">That password isn&apos;t right. Try again.</p>}
        <button className="button primary big">Log in</button>
      </form>
    </main>
  );
}
