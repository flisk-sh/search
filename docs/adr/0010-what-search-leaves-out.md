# 0010. What Search leaves out

- Status: proposed, waits for the owner's merge
- Date: 2026-12-27
- Changes: [0008](0008-sites-people-add-are-indexed.md): the list of blocked sites is for all web results, not only for our own index

## Context

Search is open to everybody, and other Flisk sites show its results. Results that nobody looked at can be of a kind that does not suit everybody, and sources do not always say so. Pictures came from all files of Wikimedia Commons, which anybody may add to.

## Decision

1. **Pictures and videos come only from sources that we chose.** Pictures are the lead pictures of Wikipedia articles whose title or description fits the search. Videos come from videos.flisk.si, which has [a list of places](https://github.com/flisk-sh/videos/blob/main/docs/adr/0026-the-wider-search-asks-only-places-we-trust.md). Look at what a source publishes before you add it.
2. **Web engines are asked for their moderate setting.** Strict also hides ordinary pages about health and news.
3. **The list of blocked sites** (`src/blocked.js`) is for all web results, the API and the MCP server included, and for answers that we kept before. **Report** under a result is the way to tell us.
4. **No list of words.** It misses items that are badly described, and it hides good pages.
5. **The rules run in Search**, before results are shown or sent, so nobody who asks Search can skip them.
6. **The page allows pictures only from the sites of the videos on it**, in place of a fixed list that is wrong as soon as Videos has a new place.

## What this does not cover

- An encyclopedia is for everybody and still has articles and pictures on every subject.
- Pictures of a place on the map: its own site, Wikidata, and photos on Wikimedia Commons that were taken there.
- A page that somebody asks for by its address (`/v1/contents`), and what the AI overview writes.
- No filter catches everything.

## Consequences

- Fewer pictures, and none for many searches. English words find the most.
- The blocked list is empty today. It grows with reports.

## Alternatives

- **Every site filters for itself.** The rules drift apart ([0009](0009-flisk-sites-get-outside-results-from-search.md)).
- **A model that judges each result.** Slow, and it costs money.
