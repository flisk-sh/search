# 0001. Web pages that answer only the first word of a question are marked, not hidden or fixed by guessing

- Status: accepted (the owner released it on 2026-12-25)
- Date: 2026-12-25

## Context

"dentist Amsterdam" showed pages from Texas. Our SearXNG ([flisk-sh/searx](https://github.com/flisk-sh/searx)) runs in the United States, and from
there Bing often answers for the first word only. Others report the same: [searxng#6671](https://github.com/searxng/searxng/issues/6671) and
[serpapi#4523](https://github.com/serpapi/public-roadmap/issues/4523). Quotes, hyphens, commas and plus signs did not change it.

## Decision

`markFirstWordOnly` (`src/web.js`) judges each engine. When three or more of its pages name the first word and none names another, those pages are
marked. If the map answers the question, they are left out. Otherwise they come last and the page says which word they match.

Questions with short, numbered or accented words are not judged, because a right answer may use another name (NYC, Köln). A year is the exception:
it counts next to an ordinary word.

## Options

| Option | Why (not) |
| --- | --- |
| **Mark the pages** | Chosen. Free, honest, and it removes nothing that could be right without saying so. |
| Send a region (`language=en-GB`) | Tried live in #134 and put back in #135: it brought unrelated pages for every question. Do not send one. |
| Move the search server to the EU | Later, if at all. The host's EU region needs a separate project and key, a payment method and its support team. Nobody has shown that Bing then reads the whole question. |
| Tavily | Its terms forbid storing results, and we keep answers for an hour. |
| LangSearch | Needs an account. Not tried. |
| Brave Search API | Paid after a small monthly credit. |
| Marginalia | The free key is for non-commercial use. |

## Consequences

- Some questions still get few good web pages. The page says so instead of looking wrong.
- Look at this again when an EU server can be tried for free, or when a source allows storing answers for an hour at no cost.
- Before the next change to web results, compare the same questions before and after the release, and put the old version back if it is worse.
