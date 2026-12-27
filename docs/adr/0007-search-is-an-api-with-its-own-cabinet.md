# 0007. Search is an API with its own cabinet, and part of Platform

- Status: accepted (the owner said "Yes, all of it" on 2026-12-27)
- Date: 2026-12-27

## In short

- Search gets a real API under `/v1`: find pages, and read their text in the same call. The names of its fields are Exa's, so moving from Exa is a small change.
- It gets a cabinet at `search.flisk.si/console`: keys, use, a place to try a question, and your sites.
- It joins Platform the way Inference and Host do: its own service, its own keys, and a screen in Platform.
- We cannot be as good as Exa at first, because we have no index of our own. [ADR 0008](0008-sites-people-add-are-indexed.md) starts one.

## Context

The owner, 2026-12-27: Search should be like Exa, have its own cabinet and API, and be part of Platform like Inference and Host.

**What Exa offers** (read on its pages on 2026-12-27):

| Exa | What it does | Price for 1,000 |
| --- | --- | --- |
| [`/search`](https://exa.ai/docs/search/quickstart) | Pages for a question. `lite` takes about 0.2 s, `auto` about 1 s, `deep` 3 to 12 s. Can return text, quotes and an answer in a shape you choose | [$4 to $15](https://exa.ai/docs/admin/pricing) |
| `/contents` | The text of pages you name | $1 per kind of text |
| `/answer` | A written answer with sources | $5 |
| Monitors, Agent, Websets | Repeated searches, long research, lists of companies or people | From $2, up to $1 for one hard Agent run |

Everybody gets $10 of it free each month. `/findSimilar` is [on its way out](https://exa.ai/docs/reference/deprecations) and `/research` is gone, so we do not copy them.

**What Search has today:**

- `/api/search` is open to everybody without a key, at 60 requests a minute for one address. It gives titles, links and short descriptions, not the text of a page.
- An MCP server with four tools, and one for the web in [Connectors](https://github.com/flisk-sh/connectors/blob/main/connectors/web-search.json), which can also read a page.
- The general web results come from our SearXNG, which asks Bing and Brave. The rest come from Wikipedia, GitHub, Hacker News, Stack Overflow and arXiv.
- No accounts and no database.

## Decision

### The API

| Call | What it does | When |
| --- | --- | --- |
| `POST /v1/search` | `query`, `numResults` (at most 10), `includeDomains`, `excludeDomains`, `contents.text`, `contents.highlights` | P0 |
| `POST /v1/contents` | The text of up to 5 addresses | P0 |
| `GET /v1/usage` | What this key used today, and what is left | P0 |
| `/v1/sites…` | Your sites and their pages ([0008](0008-sites-people-add-are-indexed.md)) | P1 |
| `POST /v1/answer` | An answer with sources, written by Inference on the caller's own share | P2 |

```sh
curl https://search.flisk.si/v1/search \
  -H "Authorization: Bearer search_…" -H "content-type: application/json" \
  -d '{"query": "how to deploy a react app", "numResults": 5, "contents": {"highlights": true}}'
```

It answers `{"requestId", "results": [{"title", "url", "publishedDate", "highlights", "text", "source"}]}`. `source` is ours: it says where a result came from, `flisk` for our own index. A field of Exa that we do not have is refused with its name, never silently ignored.

It follows the rules in [platform ADR 0022](https://github.com/flisk-sh/platform/blob/main/docs/adr/0022-every-product-has-an-api.md): `/openapi.json`, the same errors, keys stored as hashes. `/api/search` and `/mcp` stay as they are.

### The limits

One person gets 200 calls a day over all their keys, and everybody together 5,000. Both are first guesses. They exist because all Flisk Workers share 100,000 requests a day, and our SearXNG is one small machine. It is free and no plan is sold.

### The cabinet

`search.flisk.si/console`, made from the portal template, with sign-in through login.flisk.si:

- **Try it:** a question, the result, and the same call as code.
- **Keys:** make, name and remove. A key is shown once.
- **Use:** calls a day for each key.
- **Sites:** from 0008.

### In Platform

- A screen **Search** for the chosen app: is it in Flisk Search, and how many of its pages. Platform asks with a signed call ([connectors ADR 0171](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0171-search-joins-the-signed-calls.md)).
- Its keys are made in Platform's **Keys** next to those of Inference, or in the cabinet. They are the same keys.
- `flisk.search.find()` and `flisk.search.read()` in Platform's `sdk.js`.

### What we store

A D1 database with people, hashes of keys and a count for each key and day. **No question is stored or logged**, as today. The privacy page says so, and `/person-data` answers download and delete.

### Reading a page

`/v1/contents` fetches addresses that strangers name. It uses the rules that `read` in Connectors has: public http and https only, every redirect checked again, a size limit and a time limit. It obeys the site's `robots.txt`. The text is data from strangers, and the docs say so to people who give it to a model.

## Options

ICE is impact, confidence and ease, each from 1 to 10, multiplied. The scores are our judgement.

| Option | Impact | Confidence | Ease | ICE | Why |
| --- | --- | --- | --- | --- | --- |
| **A. Our API over today's sources, and our own index next to them** | 8 | 5 | 6 | **240** | Useful soon, costs nothing, and gets better with 0008 |
| B. The same over [Brave's API](https://api-dashboard.search.brave.com/documentation/pricing) | 7 | 6 | 5 | 210 | Better pages. $5 for 1,000 after the first $5 a month. The next step when somebody pays |
| C. Pass questions on to Exa | 6 | 5 | 6 | 180 | Exa's quality at Exa's price, and then we are a shop for Exa |
| D. Our own index of the whole web first | 9 | 1 | 1 | 9 | What makes Exa good. Not possible on a free plan |
| E. Only keys and a cabinet for `/api/search` | 4 | 6 | 8 | 192 | Less work, but without the text of pages it is not what people use Exa for |

## Risks

- **Whose results are they?** SearXNG reads the pages of Bing and Brave, not a paid API. We already show those results without a key. Offering them as an API for other people's products is a bigger step, and we have not read what their terms say about it. **Before the API is announced, somebody reads them.** Before anything is sold, those results come from a source we pay for, or from our own index.
  - **They were read on 2026-12-27.** [Microsoft's agreement](https://www.microsoft.com/en/servicesagreement/upcoming) (13.f.i) gives Bing's material for noncommercial, personal use, and asks for permission to build your own products with it. [Brave's API terms](https://api-dashboard.search.brave.com/terms-of-service) (3.b.xii) forbid passing results on, so option B is out too.
  - So the API leaves out SearXNG and DuckDuckGo. It finds pages on Wikipedia, GitHub, Stack Overflow, Hacker News and arXiv, in the ranker, and in our own index ([0008](0008-sites-people-add-are-indexed.md)). `/v1/contents` reads any public page.
- **It can be slow or empty.** A source can be down or have nothing. The answer says when a source failed (`degraded`), as `/api/search` does.
- **Measured on 2026-12-27** with the open sources alone, before our own index: the right site is first for 20% of the 50 questions and in the first five for 30%. 6% find nothing. Half of the answers come within 0.4 s. The rows are in [docs/bench/questions.json](../bench/questions.json). Most misses are documentation sites, which none of these sources has.
- **It is not search by meaning.** We rank by words. Do not write "like Exa" on the page until the same 50 questions have been put to both.

## Order of work

- **P0:** D1, keys, `/v1/search`, `/v1/contents`, `/v1/usage`, `/openapi.json`, and the cabinet with Try it, Keys and Use.
- **P0:** 50 questions (`scripts/bench.js`), with the result in `docs/bench`. Search alone for now: nobody signed up for a key of Exa, so its column stays empty.
- **P1:** the screen in Platform, the SDK, and Sites.
- **P2:** `/v1/answer`. Built on 2026-12-27 through Inference, which the owner chose on a card ("Yes, through Inference"). Search makes one signed call for the person of the key ([connectors ADR 0172](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0172-search-asks-inference-for-an-answer.md)), and it is one of their 20 free chat requests a day there. The token carries their GitHub number, because Search keeps no name. The model gets the passages of at most five pages, and an answer with no page is not written.
  - Before that: it needs neurons, and Search's share is [500 a day](https://github.com/flisk-sh/.github/blob/main/docs/adr/0012-each-service-has-a-share-of-the-free-ai.md).

## Consequences

- Search stops being a Worker without a database. `AGENTS.md` and the README say that it has none, so they change with the first step.
- Search has accounts for the first time, and with them a sign-in, a privacy page and requests to delete.
- Searching on the site stays as it is: no account, no key.
