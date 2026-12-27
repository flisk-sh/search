# search.flisk.si

Search the web and the map in one box. A Cloudflare Worker. Searching needs no account and is not stored. For the API it keeps hashes of keys and a count of calls a day. It also has a small index of its own, with the pages of Flisk's sites, of apps on Flisk Ship and of sites that people add in the cabinet (/console/sites). Its pages are also compared by meaning, with a model on Workers AI.

- Web results: our own SearXNG ([flisk-sh/searx](https://github.com/flisk-sh/searx), when `SEARXNG_URL` and the `SEARXNG_TOKEN` secret are set), Wikipedia, Hacker News, GitHub, Stack Overflow, arXiv and DuckDuckGo, ranked with bm25 (`src/web.js`, taken from chat.flisk.si). DuckDuckGo, Google and Bing block Cloudflare, so without SearXNG the general web results are thin.
- Places: [Photon](https://photon.komoot.io), the free OpenStreetMap geocoder (`src/places.js`). Each place links to maps.flisk.si.
- Advanced search: the sparkle icon opens `chat.flisk.si/?mode=search&q=…`.
- `/embed` is the mini search bar on maps.flisk.si. Only `MAPS_ORIGIN` may frame it, and it sends picked places only to that origin.

## API

Find pages and read their text from your code. Make a free key at [search.flisk.si/console](https://search.flisk.si/console): 200 calls a day.

```bash
curl https://search.flisk.si/v1/search \
  -H "Authorization: Bearer $SEARCH_KEY" -H "content-type: application/json" \
  -d '{"query": "how to deploy a react app", "numResults": 5, "contents": {"highlights": true}}'
```

`POST /v1/contents` reads up to 5 public pages, `POST /v1/answer` writes a short answer with its sources, and `GET /v1/usage` says what is left today. Every field is in [openapi.json](https://search.flisk.si/openapi.json). It finds pages on Wikipedia, GitHub, Stack Overflow, Hacker News and arXiv, not on the whole web ([why](docs/adr/0007-search-is-an-api-with-its-own-cabinet.md)).

The older open calls, without a key and used by the search page: `/api/search?q=`, `/api/places?q=&lat=&lon=`, `/api/reverse?lat=&lon=` (public JSON, CORS open).

## Bots and the free plan

The Worker runs on Workers Free: 100,000 requests a day for the whole account, 50 subrequests per request, and 10,000 Workers AI neurons a day shared with chat.flisk.si and others (this site stops at its own share of them, `AI_SHARE_NEURONS`: [ADR-0012](https://github.com/flisk-sh/.github/blob/main/docs/adr/0012-each-service-has-a-share-of-the-free-ai.md)). A scraper walking `/?q=` URLs spends all three, which is what happened in December 2026.

Two layers, and both are needed:

**In the Worker** (`src/guard.js`, before any source is called):
- a crawler that names itself (Bytespider, GPTBot, CCBot, AhrefsBot, Scrapy, headless Chrome, …) gets a 403, except on `/mcp` and `/v1`, where programs are the point; Googlebot and Bingbot are not on the list,
- one address over 60 requests a minute gets a 429 (the `RATE` binding in `wrangler.toml`, counted per data centre, no storage),
- `/api/overview` answers only the page itself (`Sec-Fetch-Site: same-origin` or a `Referer` from `PUBLIC_ORIGIN`): it is the only route that spends neurons,
- `robots.txt` disallows `/*?`, `/api/`, `/embed`, `/mcp` and names the AI crawlers explicitly.

**At the edge, in the Cloudflare dashboard** (free, and these requests never reach the Worker, so they do not count against the 100,000):
1. Security → Bots: turn on **Bot Fight Mode** and **Block AI bots**.
2. Security → WAF → Rate limiting rules: one rule for `http.request.uri.path contains "/api/"`, 20 requests per 10 seconds per IP, action Block for 1 minute.
3. Security → WAF → Custom rules: block `http.user_agent contains "bot"` unless it is Googlebot, Bingbot or DuckDuckBot, and block requests whose path starts with `/` and that have no `Accept` header.
4. Caching → Cache Rules: cache `/` and `/robots.txt` at the edge (`/` is already `max-age=300` in the Worker).

If `wrangler deploy` ever rejects the `[[ratelimits]]` binding on the account's plan, comment it out: `guard.js` skips the budget gate when the binding is missing.

## Make it the default search engine

The site publishes an OpenSearch descriptor at `https://search.flisk.si/opensearch.xml` (search template `https://search.flisk.si/?q={searchTerms}`), and every page advertises it with a `<link rel="search">` tag.

- **Dia** (and any Chromium browser): open `https://search.flisk.si`, then go to Settings, Search engine, Manage search engines. The site should appear under "Add search engine" (or add it by hand: name `Flisk Search`, keyword `flisk`, URL `https://search.flisk.si/?q=%s`). Then choose "Make default".
- **Firefox**: open the site and use the address bar's "Add search engine" entry.

## Use it from Claude

<a href="https://mcps.flisk.si/#flisk-search"><img width="380" height="200" src="https://mcps.flisk.si/card/flisk-search.svg" alt="Flisk Search MCP server"></a>

A read-only remote MCP server at `https://search.flisk.si/mcp` (JSON-RPC 2.0 over HTTP POST, no account, no keys). Tool calls are counted: a tool name and a total in a Durable Object, nothing about the call; `GET /api/count` answers `{"made": N}`. Tools: `search_web` (`sources: "open"` asks only the sources of the API, for products that pass the results on), `search_places`, `reverse_geocode`, `place_details`. It has no prompts: Claude would ask for the list in every session, and each question runs the Worker.

```bash
claude mcp add --transport http flisk-search https://search.flisk.si/mcp
```

Or add it as a custom connector in Claude with that URL. The icon is at `/icon-512.png` (delivered from flisk-sh/flisk-emoji as `src/icon.js` and `src/icon-512.js`; do not edit them).

```bash
bun install
bun run dev             # http://localhost:8798, expects maps on :8797
bun run --cwd web dev   # the cabinet at /console, with a stand-in for the sign-in
bun run check           # lint, types, tests, build and a dry-run bundle
```
