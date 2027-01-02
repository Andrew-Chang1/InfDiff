type Env = Record<string, string | undefined>;

const PAIRS = [["KV_REST_API_URL", "KV_REST_API_TOKEN"], ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]];

/** Finds the database's address and token. Vercel lets people put a prefix before the names, such as STORAGE_. */
export function findDatabase(env: Env): { url: string; token: string } | null {
  for (const [u, t] of PAIRS)
    for (const key of Object.keys(env).filter((k) => k === u || k.endsWith(`_${u}`)).sort((a, b) => a.length - b.length)) {
      const url = env[key];
      const token = env[key.slice(0, -u.length) + t];
      if (url && token) return { url: url.replace(/\/$/, ""), token };
    }
  return null;
}

/** Names only, never values: helps explain why the app is still in demo mode. */
export const databaseNames = (env: Env) => Object.keys(env).filter((k) => env[k] && /(^|_)(KV|REDIS|UPSTASH)_/.test(k)).sort();
