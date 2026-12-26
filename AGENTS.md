# AGENTS.md

search.flisk.si: a Cloudflare Worker (`src/index.js`). No database, no secrets, no dependencies. Two things are stored, both numbers in a Durable Object: the count of MCP tool calls per tool name (`src/counter.js`), and how many Workers AI neurons the site used today (`src/share.js`). Call the model only through `sharedAI()`, which stops at this site's share (`AI_SHARE_NEURONS`).

- Check before you push: `bun test` and `bunx wrangler@4 deploy --dry-run --outdir dist-worker` (CI runs both).
- Run locally: `bun run dev` (port 8798), with maps.flisk.si's `bun run dev` on 8797. `wrangler dev` does not work under Bun.
- `wrangler deploy` is the user's call. Never run it without asking.
- `/embed` may be framed only by `MAPS_ORIGIN` and posts messages only to it. Keep both.
- Places come from Photon (photon.komoot.io), with Nominatim as the fallback. Both are free, fair-use services: keep the Cache API in front of them, never send Nominatim more than one request a second, and do not hammer Photon from tests or scripts (it blocked a dev machine on 2026-11-28 after a burst of ~25 requests).
- Why search works as it does: [docs/adr](docs/adr). Read 0001 before a change to web results and 0002 before a change to places.
- Web results (`src/web.js`) come from chat.flisk.si's search engine; fixes there may apply here too.

<!-- gel:principles:start -->
## Flisk principles

These hold for every Flisk repository. This repository's own documents win where they differ.

- Before you change what a person sees, or decide what to build: [product principles](https://github.com/flisk-sh/.github/blob/main/docs/PRODUCT.md) and [design principles](https://github.com/flisk-sh/.github/blob/main/docs/DESIGN.md).
- Before you add or judge a security measure: the [threat model](https://github.com/flisk-sh/.github/blob/main/docs/SECURITY.md). It says what we accept, too.
- Before you open a pull request: run `/code-review` on the change and check the result in the running product ([why](https://github.com/flisk-sh/.github/blob/main/docs/adr/0009-claude-reviews-and-the-merge-job-approves.md)).
- A pull request that waits for the owner stays a draft and says for what, on a line of its own in its description: `Waits for: the owner, to say if it goes live`. Without that line it counts as forgotten after three hours ([why](https://github.com/flisk-sh/gel/blob/main/docs/adr/0057-a-draft-that-waits-for-the-owner-is-told-from-a-forgotten-one.md)).

GEL writes this block. Change it [in flisk-sh/gel](https://github.com/flisk-sh/gel/blob/main/lib/batch/principles.mjs).
<!-- gel:principles:end -->
