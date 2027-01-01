# InfDiff

A knowledge map for teams. Share a link and it lands on a living map, joined to everything related, with a short reason on every connection.

## Run it

```bash
npm install
npm run dev
```

There is no login in development. With no settings it opens in **demo mode**: a sample map with made-up pieces, saved only in your browser.

`npm test` runs the unit tests and `npm run build` makes a production build.

## Team map and my map

The switch at the top left moves between two maps that work the same way.

- **Team map**: what everyone shares, with the leaderboard, votes and followed topics.
- **My map**: private to one person. It is stored only in that browser, so it doesn't follow people between devices. When someone adds a link, the server opens it to read its title and text, but keeps nothing. Settings has buttons to download a copy and load it elsewhere.

**Save to my map** copies a team piece across. **Share with team** opens the share form first, and leaves private notes behind.

## The login wall

A deployed site shows nothing until someone enters the password. Set it in Vercel under **Settings, Environment Variables** as `SECRET_KEY`, then redeploy. Until it is set, the site stays locked. A login lasts 30 days on each device, and changing the password signs everyone out. Never put the password in this repository.

## Turn on the shared team map

On Vercel, in the project:

1. **Storage**: add an Upstash Redis database and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
2. Optional: add `ANTHROPIC_API_KEY` so Claude writes summaries, topics and link reasons. Each share makes one billed Claude call. Without it, links come from comparing wording.
3. Redeploy.

## How it works

| Part | Where |
| --- | --- |
| Rules for adding, merging and linking | `src/lib/core.ts` |
| Word-overlap similarity | `src/lib/text.ts` |
| Claude analysis | `src/lib/analyze.ts` |
| Reading a shared page safely | `src/lib/extract.ts` |
| Login wall | `src/proxy.ts`, `src/lib/session.ts` |
| Personal map | `usePersonal` in `src/lib/client.ts`, `src/lib/personal.ts` |
| Shared storage | `src/lib/store.ts` |
| Leaderboard scoring | `src/lib/leaderboard.ts` |
| Map layout, movement and drawing | `src/components/engine.ts` |

The same rules run in the browser (demo) and on the server (shared).

## Limits of this version

- One shared password opens the map, and people type their own names. There are no accounts, so names and votes rest on trust.
- Followed topics alert you only while InfDiff is open in a tab.
- Sharing is by link, by title, or with the bookmark button in Settings. There is no Slack bot yet.
- The map refreshes every six seconds.
