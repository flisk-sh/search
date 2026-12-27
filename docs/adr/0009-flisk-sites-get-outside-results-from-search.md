# 0009. Flisk sites get outside results from Search

- Status: proposed, waits for the owner's merge
- Date: 2026-12-27

## Context

Search, Chat and Connectors each carry code that asks outside sources: Chat had it first, Search copied it, Connectors has a copy that can be switched on. Videos asks its own places. A rule that is added in one of them does not reach the others.

## Decision

1. **Search is the only product that searches the web and pictures.** Its rules are in [0010](0010-what-search-leaves-out.md).
2. **Flisk sites ask Search from their server.** The public API ([0007](0007-search-is-an-api-with-its-own-cabinet.md)) stays as it is.
3. **Chat and Connectors remove their copies** of the search code.
4. **Videos keeps its picks, its channels and its list of places** ([its ADR 0026](https://github.com/flisk-sh/videos/blob/main/docs/adr/0026-the-wider-search-asks-only-places-we-trust.md)). The code that asks these places stays there too, and Search asks Videos. Videos never asks Search for videos, so the two never ask each other in a circle.
5. **Library keeps asking Wikipedia itself.** It is one source, and Library needs whole articles.
6. **When Search does not answer,** a site shows its own content and says so. It does not ask the outside source itself.

Each step is a pull request of its own, in the order Search, Connectors, Chat.

## Consequences

- One place to change a rule or a source.
- When Search is down, outside results are missing on every site.
- One more request inside Cloudflare for each search of another site. Cloudflare says that calls between Workers add [no fee on the paid plan](https://developers.cloudflare.com/workers/platform/pricing/) and does not say so for the free one, which allows 100,000 requests a day for all our sites. Measure it with Chat, the first to move.
- The API leaves out SearXNG and DuckDuckGo, because of their terms. Whether our other sites may show their results has to be settled before a site moves that shows them now. The MCP tool `search_web` therefore takes `sources: "open"`, which asks only the sources of the API. Chat uses it for guests.

## Alternatives

- **Move the video search of Videos here as well.** Rejected by the owner on 2026-12-27. The list of places would be needed twice, here to find videos and in Videos to decide what plays. A free Worker may make 50 requests for one page, and a search here already makes many of them; asking each place from here adds up to eight more, or one more page request for each search.
- **A shared code library.** Each site has to update it, so the rules drift apart.
- **A service that only filters.** One more thing to run, for a rule that belongs in the search.
