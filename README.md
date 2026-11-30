# search.flisk.si

Search the web and the map in one box. A Cloudflare Worker with no database, no keys and no dependencies.

- Web results: our own SearXNG ([flisk-sh/searx](https://github.com/flisk-sh/searx), when `SEARXNG_URL` and the `SEARXNG_TOKEN` secret are set), Wikipedia, Hacker News, GitHub, Stack Overflow, arXiv and DuckDuckGo, ranked with bm25 (`src/web.js`, taken from chat.flisk.si). DuckDuckGo, Google and Bing block Cloudflare, so without SearXNG the general web results are thin.
- Places: [Photon](https://photon.komoot.io), the free OpenStreetMap geocoder (`src/places.js`). Each place links to maps.flisk.si.
- Advanced search: the sparkle icon opens `chat.flisk.si/?mode=search&q=…`.
- `/embed` is the mini search bar on maps.flisk.si. Only `MAPS_ORIGIN` may frame it, and it sends picked places only to that origin.

API: `/api/search?q=`, `/api/places?q=&lat=&lon=`, `/api/reverse?lat=&lon=` (public JSON, CORS open).

## Make it the default search engine

The site publishes an OpenSearch descriptor at `https://search.flisk.si/opensearch.xml` (search template `https://search.flisk.si/?q={searchTerms}`), and every page advertises it with a `<link rel="search">` tag.

- **Dia** (and any Chromium browser): open `https://search.flisk.si`, then go to Settings, Search engine, Manage search engines. The site should appear under "Add search engine" (or add it by hand: name `Flisk Search`, keyword `flisk`, URL `https://search.flisk.si/?q=%s`). Then choose "Make default".
- **Firefox**: open the site and use the address bar's "Add search engine" entry.

## Use it from Claude

A read-only remote MCP server at `https://search.flisk.si/mcp` (JSON-RPC 2.0 over HTTP POST, no account, no keys). Tools: `search_web`, `search_places`, `reverse_geocode`, `place_details`. Prompts: `search_the_web`, `find_a_place`.

```bash
claude mcp add --transport http flisk-search https://search.flisk.si/mcp
```

Or add it as a custom connector in Claude with that URL. The icon is at `/icon-512.png` (regenerate with `bun scripts/make-icon.js`).

```bash
bun test
bun run dev        # http://localhost:8798, expects maps on :8797
bun run check      # wrangler dry-run bundle
```
