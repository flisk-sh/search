# AGENTS.md

search.flisk.si: a Cloudflare Worker (`src/index.js`) with one dependency (`jose`, for tokens), and a cabinet at `/console` (`web/`, made from flisk-sh/portal-template). Two numbers are stored in Durable Objects: the count of MCP tool calls per tool name (`src/counter.js`), and how many Workers AI neurons the site used today (`src/share.js`). Call the model only through `sharedAI()`, which stops at this site's share (`AI_SHARE_NEURONS`).

- The API (`src/v1.js`, [ADR 0007](docs/adr/0007-search-is-an-api-with-its-own-cabinet.md)) keeps hashes of keys and calls a day in D1 (`src/keys.js`, `schema.sql`). Never store or log a question, a key or an address that somebody asked to read.
- A change to a call of the API goes into `src/openapi.js` too; `test/v1.test.js` compares them. A change that breaks callers gets a new path.
- The API never uses SearXNG or DuckDuckGo: their terms do not let us pass the results on (`API_SOURCES`).
- `/v1/contents` opens addresses that strangers name. Every one, and every redirect, goes through `src/address.js` and `src/robots.js`.
- Our own index ([ADR 0008](docs/adr/0008-search-indexes-the-sites-people-add-and-the-apps-on-ship.md)): `src/reader.js` (a Durable Object, one page a second) calls `step()` in `src/pages.js`, which stores what `src/index-page.js` reads. Every change of a row of `pages` that is `in` goes through `wordsOut` and `wordsIn`, or the search in text breaks. `GET /api/index` says how big it is and starts the reader. A site is ours only when it is in `src/own-sites.js`.
- Other Flisk services call `src/services.js` with a signed token. What each may do is its `CALLERS`: keep it to the table in flisk-sh/connectors ADR 0171. `src/service-jwt.js` and `src/person-data.js` are copies: never edit them here. A new table with something about a person goes into `person()` there too.
- Never edit `web/kit/`: change flisk-sh/portal-template, then `bun run --cwd web kit update`. A new screen also goes into `isCabinetPage` (`src/cabinet.js`).
- Check before you push: `bun install`, then `bun run check` (lint, types, tests, build, a dry-run bundle; CI runs the same).
- Run locally: `bun run dev` (port 8798), with maps.flisk.si's `bun run dev` on 8797. `wrangler dev` does not work under Bun. It prints a key for the API. The cabinet with a stand-in for the sign-in: `bun run --cwd web dev`.
- A merge to main puts it live (`.github/workflows/deploy.yml`). Never run `wrangler deploy` by hand.
- `/embed` may be framed only by `MAPS_ORIGIN` and posts messages only to it. Keep both.
- Places come from Photon (photon.komoot.io), with Nominatim as the fallback. Both are free, fair-use services: keep the Cache API in front of them, never send Nominatim more than one request a second, and do not hammer Photon from tests or scripts (it blocked a dev machine on 2026-11-28 after a burst of ~25 requests).
- Why search works as it does: [docs/adr](docs/adr). Read 0001 before a change to web results and 0002 before a change to places.
- What is left out ([ADR 0010](docs/adr/0010-what-search-leaves-out.md)): pictures and videos come only from sources we chose, engines are asked for their moderate setting, and `src/gate.js` asks the list of all Flisk sites (flisk-sh/connectors, `ethics/rules.json`) which places go first and which are never shown. `src/ethics.js` is a copy from flisk-sh/gel: never edit it here. Other Flisk sites get their outside results here ([ADR 0009](docs/adr/0009-flisk-sites-get-outside-results-from-search.md)), so a new source belongs in this repository, not in theirs.
- Web results (`src/web.js`) come from chat.flisk.si's search engine; fixes there may apply here too.

<!-- gel:principles:start -->
## Flisk principles

These hold for every Flisk repository. This repository's own documents win where they differ.

- Before you change what a person sees, or decide what to build: [product principles](https://github.com/flisk-sh/.github/blob/main/docs/PRODUCT.md) and [design principles](https://github.com/flisk-sh/.github/blob/main/docs/DESIGN.md).
- Before you add or change what a person can do on a product: [a program can do it too](https://github.com/flisk-sh/.github/blob/main/docs/PRODUCT.md#a-program-can-use-it-too), through one main way in (a script tag or SDK, an HTTP API, or MCP, chosen by who uses it), or with a written reason why not.
- Before you add or judge a security measure: the [threat model](https://github.com/flisk-sh/.github/blob/main/docs/SECURITY.md). It says what we accept, too.
- Before you name a thing, in code or on a page: the [shared glossary](https://github.com/flisk-sh/.github/blob/main/docs/GLOSSARY.md). One thing has one word in every repository, and here the shared word wins over a repository's own.
- Before you open a pull request: run `/code-review` on the change and check the result in the running product ([why](https://github.com/flisk-sh/.github/blob/main/docs/adr/0009-claude-reviews-and-the-merge-job-approves.md)).
- A pull request that fixes a bug names the kind of mistake and what keeps it away, each on a line of its own in its description: `Mistake: list-read-one-page` and `Keeps: rule unread-page`. The second time a kind is seen, a test of one case is not enough ([why](https://github.com/flisk-sh/gel/blob/main/docs/adr/0105-a-fix-says-what-keeps-its-mistake-away.md)).
- A pull request that waits for the owner stays a draft and says for what, on a line of its own in its description: `Waits for: the owner, to say if it goes live`. Without that line it counts as forgotten after three hours ([why](https://github.com/flisk-sh/gel/blob/main/docs/adr/0057-a-draft-that-waits-for-the-owner-is-told-from-a-forgotten-one.md)).

GEL writes this block. Change it [in flisk-sh/gel](https://github.com/flisk-sh/gel/blob/main/lib/batch/principles.mjs).
<!-- gel:principles:end -->
