# 0010. What Search leaves out

- Status: proposed, waits for the owner's merge
- Date: 2026-12-27
- Changed: 2026-12-28, by the ethics gate ([ADR 0174](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0174-an-ethics-gate-for-everything-that-comes-in.md) in flisk-sh/connectors, accepted by the owner): points 3 and 4
- Changed: 2027-01-02: the order within the first places, for a product that the question names (point 3)
- Changes: [0008](0008-sites-people-add-are-indexed.md): the list of blocked sites is for all web results, not only for our own index

## Context

Search is open to everybody, and other Flisk sites show its results. Results that nobody looked at can be of a kind that does not suit everybody, and sources do not always say so. Pictures came from all files of Wikimedia Commons, which anybody may add to.

## Decision

1. **Pictures and videos come only from sources that we chose.** Pictures are the lead pictures of Wikipedia articles whose title or description fits the search. Videos come from videos.flisk.si, which has [a list of places](https://github.com/flisk-sh/videos/blob/main/docs/adr/0026-the-wider-search-asks-only-places-we-trust.md). Look at what a source publishes before you add it.
2. **Web engines are asked for their moderate setting.** Strict also hides ordinary pages about health and news.
3. **One list for all of Flisk says which places are trusted and which are blocked.** It is `ethics/rules.json` in flisk-sh/connectors, and only the owner approves a change to it. Search reads it at most every five minutes (`src/gate.js`) and keeps a copy for when it cannot. The API and the MCP server follow it too, and so do answers that we kept before.
   - **Blocked** places are never shown, and never in our index.
   - **Trusted** places go first in web results and everything else stays below them, in the order it had. That needs a page that fits the question, and one site gets at most two of the first places. Our own sites get no better place ([0008](0008-sites-people-add-are-indexed.md)).
   - **The product that the question names** comes before other trusted places, listed or not: first a page of its own site about the question, then its home page, and its code last. Its own site is one whose registered name is the name of the product (`src/site-of.js`), never a place where anybody can publish. Most words are also the name of some company, so a page of a product that the ranker does not know must have every word of the question. A repository that only has a word of the question for a name ("container" in "css container queries") is not that product (`src/ranker.js`).
   - **Repositories and stories** get three places each while other pages wait, and a repository with few stars counts half.
   - **AI answers** are written from trusted pages that fit the question when there are any, and from the site of a product that the question names.
   - **Report** under a result is the way to tell us.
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
- A new entry blocks within a few minutes. The order of an answer that we kept changes when that answer runs out, after an hour at most.
- Measured on 2026-12-28 with the 50 questions of `scripts/bench.js`, on the answers that the live site gave: the right site was first in 14 before and in 18 after, and in the first five in 31 before and in 32 after. In no question did the right site lose the first place. In one it went from the third place to the fourth, below an article of Wikipedia.
- Measured on 2027-01-02, the same way, for the change of that day: on the 50 questions the right site was first in 17 before and in 30 after, and in the first five in 35 and in 37. On 32 questions that were written before the change: first in 16 and in 19. Both are the order of answers that were kept, not new searches.

## Alternatives

- **Every site filters for itself.** The rules drift apart ([0009](0009-flisk-sites-get-outside-results-from-search.md)).
- **A model that judges each result.** Slow, and it costs money.
