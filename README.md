# InfDiff

A knowledge map for teams. Share a link and it lands on a living map, joined to everything related, with a short reason on every connection.

## Run it

```bash
npm install
npm run dev
```

There is no login in development. With no settings it opens in **demo mode**: a sample map with made-up pieces, saved only in your browser.

`npm test` runs the unit tests and `npm run build` makes a production build.

[Bombadil](https://github.com/antithesishq/bombadil) clicks around by itself looking for faults. Run it on a local copy only: on the live site it would add, edit and delete real pieces.

```bash
npx bombadil browser test http://localhost:3000 --headless --time-limit 1m
```

## Spaces

A space is one mind map. The pills at the bottom switch between them, and the **+** adds another.

- **Team spaces** are shared. Everyone with the password can see them, add to them and delete the ones people made. **Team space** is always there.
- **Private spaces** have a lock. They are stored only in that browser, so they don't follow people between devices. When someone adds a link, the server opens it to read its title and text, but keeps nothing. **My space** is always there. **This space** in the control panel has links to download a copy and load it elsewhere.

**Copy to a space**, on any piece, moves knowledge between them. Copying to a team space opens the share form first, and leaves private notes behind.

## The screen

- **Left**: search, sharing, topics, which connections are drawn, the overview map, and settings for the space.
- **Right**: the space's members, then its recent additions and open to-dos. Pick a member to see only theirs. Opening a piece shows its details here.
- Below 1100 pixels wide, both sides become drawers opened from the top bar.

Each piece has a to-do list in its details, and every to-do is assigned to one person. In a private space they are all yours.

A new piece is filed under a topic only when its words clearly fit one. Otherwise it goes to **Unsorted** and asks. Anything removed can be put back with **Undo** for 12 seconds, in spaces kept in the browser.

There are no accounts, so members are the people who have shared, voted or been given a to-do in a space.

## The login wall

A deployed site shows nothing until someone enters the password. Set it in Vercel under **Settings, Environment Variables** as `SECRET_KEY`, then redeploy. Until it is set, the site stays locked. A login lasts 30 days on each device, and changing the password signs everyone out. Never put the password in this repository.

## Turn on shared team spaces

On Vercel, in the project:

1. **Storage**: add an Upstash Redis database and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. A prefix in front of both names is fine. If the site stays in demo mode, log in and open `/api/map`: `found` lists the database variables it can see, by name only.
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
| Spaces and members | `src/lib/spaces.ts`, `useSpaces` in `src/lib/client.ts` |
| Backup files for private spaces | `src/lib/copies.ts` |
| Shared storage | `src/lib/store.ts` |
| Leaderboard scoring | `src/lib/leaderboard.ts` |
| Map layout, movement and drawing | `src/components/engine.ts` |

The same rules run in the browser (demo) and on the server (shared).

## Limits of this version

- One shared password opens the map, and people type their own names. There are no accounts, so names and votes rest on trust.
- Followed topics alert you only while InfDiff is open in a tab.
- Sharing is by link, by title, or with the bookmark button in Settings. There is no Slack bot yet.
- The space on screen refreshes every six seconds, and the others every minute.
