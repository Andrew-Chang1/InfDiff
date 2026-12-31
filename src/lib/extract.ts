import "server-only";
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import { BlockList, isIP } from "node:net";
import zlib from "node:zlib";
import { parse } from "node-html-parser";

export interface Extracted {
  url: string;
  title: string;
  site: string;
  text: string;
}
export class ExtractError extends Error {}

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const)
  blocked.addSubnet(net, bits, "ipv4");
// Only global unicast IPv6 is allowed; these are the exceptions inside it.
for (const [net, bits] of [["2001:db8::", 32], ["2002::", 16], ["2001::", 32]] as const)
  blocked.addSubnet(net, bits, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family === 6) return /^[23]/.test(ip) && !blocked.check(ip, "ipv6");
  return false;
}

// Checked at connect time, so a hostname can't pass a check and then resolve elsewhere.
const guardedLookup: typeof dns.lookup = ((host: string, opts: dns.LookupAllOptions, cb: Function) => {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.length || list.some((a) => !isPublicAddress(a.address)))
      return cb(new ExtractError("That address isn't reachable from here."));
    if (opts.all) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}) as never;

const MAX_BYTES = 2_000_000;

function get(url: URL, deadline: AbortSignal): Promise<{ status: number; location?: string; type: string; body: Buffer }> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol)) throw new ExtractError("Only web links can be shared.");
  if (url.port && !["80", "443"].includes(url.port)) throw new ExtractError("That address isn't reachable from here.");
  if (isIP(host) && !isPublicAddress(host)) throw new ExtractError("That address isn't reachable from here.");
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).get(
      url,
      {
        lookup: guardedLookup,
        signal: deadline,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; InfDiffBot/0.1; link preview)",
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "accept-language": "en;q=0.9,*;q=0.5",
          "accept-encoding": "gzip, br, deflate",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const type = String(res.headers["content-type"] ?? "");
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy();
          return resolve({ status, location: res.headers.location, type, body: Buffer.alloc(0) });
        }
        const enc = res.headers["content-encoding"];
        const decoder =
          enc === "gzip" ? zlib.createGunzip()
          : enc === "br" ? zlib.createBrotliDecompress()
          : enc === "deflate" ? zlib.createInflate()
          : null;
        const stream = decoder ? res.pipe(decoder) : res;
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () => resolve({ status, type, body: Buffer.concat(chunks) });
        stream.on("data", (c: Buffer) => {
          chunks.push(c);
          size += c.length;
          if (size > MAX_BYTES) {
            done(); // the head and opening text are what matter
            res.destroy();
          }
        });
        stream.on("end", done);
        stream.on("error", reject);
        res.on("error", reject);
      },
    );
    req.on("error", reject);
  });
}

async function fetchPage(start: string) {
  const deadline = AbortSignal.timeout(9000);
  let url = new URL(start);
  for (let hop = 0; hop < 6; hop++) {
    const res = await get(url, deadline);
    if (!res.location) return { ...res, url };
    url = new URL(res.location, url);
  }
  throw new ExtractError("That link redirects too many times.");
}

/** "Freemium - Wikipedia" on wikipedia.org becomes "Freemium". */
function dropSiteName(title: string, site: string, host: string) {
  const m = /^(.{3,}?)\s+[-|–—·•]\s+([^-|–—·•]+)$/.exec(title);
  if (!m) return title;
  const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const tail = squash(m[2]);
  return tail && (squash(host).includes(tail) || squash(site) === tail) ? m[1] : title;
}

export function readHtml(html: string, url: URL): Extracted {
  const root = parse(html, { blockTextElements: { script: false, style: false, noscript: false } });
  const meta = (...names: string[]) => {
    for (const n of names) {
      const el = root.querySelector(`meta[property="${n}"]`) ?? root.querySelector(`meta[name="${n}"]`);
      const v = el?.getAttribute("content")?.trim();
      if (v) return v;
    }
    return "";
  };
  const title = meta("og:title", "twitter:title") || root.querySelector("title")?.text.trim() || root.querySelector("h1")?.text.trim() || "";
  const site = meta("og:site_name") || url.hostname.replace(/^www\./, "");
  const description = meta("og:description", "description", "twitter:description");
  const scope = root.querySelector("article") ?? root.querySelector("main") ?? root;
  const paragraphs = scope
    .querySelectorAll("p")
    .map((p) => p.text.replace(/\s+/g, " ").trim())
    .filter((t) => t.length > 50);
  return {
    url: url.href,
    title: dropSiteName(title.replace(/\s+/g, " "), site, url.hostname).slice(0, 240),
    site: site.slice(0, 80),
    text: [description, ...paragraphs].join(" ").replace(/\s+/g, " ").trim().slice(0, 8000),
  };
}

export async function extract(raw: string): Promise<Extracted> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ExtractError("That doesn't look like a web link.");
  }
  // YouTube pages say little without scripts; its public oEmbed endpoint gives the title.
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(url.hostname)) {
    const res = await fetchPage(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(raw)}`);
    if (res.status === 200) {
      const o = JSON.parse(res.body.toString("utf8"));
      return { url: raw, title: String(o.title), site: "YouTube", text: `Video by ${o.author_name}.` };
    }
  }
  const res = await fetchPage(raw);
  if (res.status >= 400) throw new ExtractError(`The site refused to open that page (${res.status}).`);
  if (!/html|xml/.test(res.type)) {
    const name = decodeURIComponent(res.url.pathname.split("/").pop() ?? "").replace(/\.\w+$/, "").replace(/[-_]+/g, " ");
    return { url: raw, title: name, site: res.url.hostname.replace(/^www\./, ""), text: "" };
  }
  const page = readHtml(res.body.toString("utf8"), res.url);
  return { ...page, url: raw };
}
