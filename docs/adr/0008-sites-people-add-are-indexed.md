# 0008. Search indexes the sites people add, and the apps they deploy with Ship

- Status: accepted (the owner said "Yes, all of it" on 2026-12-27)
- Date: 2026-12-27
- Changed by: [0010](0010-what-search-leaves-out.md): blocked sites leave all web results

## In short

- Search gets a small index of its own: sites that their owners add, and apps put online with Flisk Ship.
- The cabinet of [0007](0007-search-is-an-api-with-its-own-cabinet.md) gets **Sites**, our version of Google Search Console: prove that a site is yours, see which pages are in, and why one is not.
- An app on Ship needs no proof and no form. Ship tells Search about it.
- This puts a site in **Flisk Search**. It does not put it in Google, and the page says so.

## Context

The owner, 2026-12-27: a developer should be able to add a website for indexing, like in Google's console, and Search should cover everything deployed with Ship.

Today Search keeps no pages. It asks others and forgets. Nobody can add a site, and an app deployed with Ship is found only if Bing or Brave happened to find it.

What Google's console does, from [its API](https://developers.google.com/webmaster-tools/v1/api_reference_index): add and remove sites, send sitemaps, look at one address, and numbers about searches. Its [Indexing API](https://developers.google.com/search/apis/indexing-api/v3/quickstart) takes only job ads and livestreams, so no tool can promise a place in Google for other pages.

[IndexNow](https://www.indexnow.org/faq) tells Bing, Yandex, Naver, Seznam, Yep and Amazon that a page changed. It does not promise that they index it.

## Decision

### Whose site is it

| Site | Proof |
| --- | --- |
| An app on Ship | None. Ship says whose it is, with a signed call |
| Any other site | One of: a file with a code at the site, a `<meta name="flisk-site">` tag, or a DNS TXT record. Search looks again every 30 days |

One site can have several owners. Adding a site does not remove it from anybody else. A path on a shared address, such as `name.github.io/shop`, is proved for that path only.

### What Sites shows

- **Pages:** in the index, waiting, or left out, with the reason in words: "robots.txt says no", "the page says noindex", "the same text as another page", "it answered 500".
- **Look at one address:** when we read it, what title and text we saw, and **Read it again**.
- **Sitemap:** we look for it in `robots.txt` and at `/sitemap.xml`. You can name another.
- **Shown in results:** how often each page was shown on a day, as a number only. **No questions.** Google shows them. We promise that a question is not stored, and we keep that promise.
- **Remove:** a page or the whole site leaves the results at once.

The same is in the API: `/v1/sites`, `/v1/sites/{id}/pages`, `/v1/sites/{id}/sitemaps`, `/v1/sites/{id}/inspect`.

### The reader

- It is called `FliskSearchBot`, with a page at `search.flisk.si/bot` that says how to keep it out.
- It obeys `robots.txt`, `noindex` and `canonical`. It reads one page a second from a site at most, and only the site that was added. It does not wander over the web.
- It keeps the title, the description, the first 8 kB of text, the language, the date and a hash of the text. No pictures and no copy of the page.
- **Limits to begin with:** 10 sites for a person, 100 pages for a site, 2,000 pages a day for all. A page of an app on Ship is also a request to our own Workers, and 2,000 is 2% of the 100,000 they share.
- It runs in a Durable Object that takes one page each time it wakes. A Worker on the free plan has 10 ms of CPU for each request. **Measure first** if a Durable Object is enough for a large page.

### Apps on Ship

[Ship ADR 0057](https://github.com/flisk-sh/ship/blob/main/docs/adr/0057-search-knows-the-apps-on-ship.md) says which apps are told and how a person says no. For Search it means:

- An app with a server sleeps 30 minutes after a deploy. So it is read right after the deploy. A page that is asleep stays in the index: Search asks Ship before it drops one.
- Reading never wakes an app, because that could cost its owner money. Ship wakes one only for a browser that opens a page.
- Ship tells Search about a stop or a delete, and the pages leave the results.

### How it is found

- The words go in a D1 table with [FTS5](https://developers.cloudflare.com/d1/sql-api/sql-statements/), SQLite's search in text.
- In `src/web.js` the index is one more source, `flisk`, ranked with the others by the same rules. A result has to match the question. At most two pages of one site are shown for a question. Adding a site gives no better place.
- Changed on 2026-12-27: the account has its 10 free databases, so Search shares Ranker's instead of having one of its own, as Fleet and Host share Inference's. Every name of ours starts with `search_`. When the whole database passes 350 of its 500 MB, new pages and vectors wait, so that Ranker can go on writing. An own database needs Workers Paid, [at least $5 a month](https://developers.cloudflare.com/workers/platform/pricing/).
- **P2, search by meaning:** the model `bge-m3` needs [1,075 neurons](https://developers.cloudflare.com/workers-ai/platform/pricing/) for a million tokens, so Search's 500 a day would be about 460,000 tokens. That is several hundred pages, if nothing else used the share. The free part of [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) keeps 5 million numbers, which is about 4,800 pages at 1,024 each.
  - Built on 2026-12-27 with one change: the numbers are in D1 and not in Vectorize. Vectorize would need a wider token for the deploy and a step in the deploy that all sites share, and the index has a few hundred pages. One bit of each number is compared first, for all pages in memory, then the numbers of the best 30. That is good for about 2,000 pages. After that Vectorize is the next step.
  - On since 2026-12-27, measured with 15 fixed questions (`/api/index?probe=1`) and 304 pages. The best page was right for five questions and had 0.57 to 0.66. Five questions that no page answers had 0.29 to 0.46, and pages that do not fit had 0.47 at most. So a page needs 0.55 (`ALIKE` in `src/meaning.js`). 101 pages had no numbers yet, so measure again when all have them.

### Room

A free D1 database holds [500 MB](https://developers.cloudflare.com/d1/platform/limits/). At a guess of 20 kB for each page with its index, that is about 25,000 pages: 250 full sites. The account has 100,000 written rows a day in D1, for all services. How many of those one page needs is measured in the first step.

## Options

ICE is impact, confidence and ease, each from 1 to 10, multiplied. The scores are our judgement.

| Option | Impact | Confidence | Ease | ICE | Why |
| --- | --- | --- | --- | --- | --- |
| **A. Our own small index of added sites and Ship apps** | 8 | 5 | 5 | **200** | It is ours, it is free, and nobody else has these pages |
| B. [Cloudflare AI Search](https://developers.cloudflare.com/ai-search/platform/limits-pricing/) reads and searches the sites | 7 | 4 | 6 | 168 | Much less code. The free part is 500 pages a day and 1,000 questions of each kind a month, which one busy day uses up |
| C. Only pass addresses on to IndexNow | 5 | 5 | 8 | 200 | A day of work and useful, but Flisk Search still has nothing of its own, and nobody sees what happened. It is P1 of A |
| D. Ask SearXNG for `site:` | 3 | 2 | 8 | 48 | Tried on 2026-12-27 with `site:flisk.si ship`: the first results were ship.com and a page about ships |
| E. Read the open web | 9 | 1 | 1 | 9 | See 0007 |

C has the same score as A and is much smaller. We choose A because C does not do what was asked.

## Order of work

- **P0:** the table, the reader and the source `flisk`, for our own sites only. Measure CPU, written rows and size for each page.
- **P0:** apps on Ship.
- **P1:** Sites in the cabinet, with proof, reasons and removal. IndexNow for sites whose owner turns it on.
- **P1:** the screen in Platform.
- **P2:** search by meaning, and how often a page was shown.

### Measured on 2026-12-27, with our own sites

- 320 steps of the reader took 75 seconds, one after the other: 278 pages of 42 sites, and 327 more addresses found.
- The database had 1.5 MB with those 278 pages, about 5 kB a page and not the 20 kB we guessed.
- D1's own count is 4 written rows for an address on the list, 3 to put its page in and 2 when the text is the same a week later. So 2,000 pages a day are at most about 14,000 of the 100,000 rows.
- One question read 51 rows.
- Not measured yet: the CPU time in the Durable Object. The largest page we tried took 4 ms on a laptop-class machine.
- Library, Videos, Pages, Voto and Jobs are left out: they show what other people wrote.

## Risks

- **Spam.** An index that anybody can add to will be used for it. Proof, sign-in, the limits, two results for a site and a list of blocked sites are the first answer. A result gets **Report**.
- **Text that talks to agents.** Our MCP server gives results to models, and a page can hide instructions. Results are marked as text from strangers. The text of a page is given only when somebody asks for it.
- **Small numbers.** With few sites most questions get nothing from this index. It helps people who look for an app by its name before it helps anybody else.

## Consequences

- Search stores the text of other people's pages. The privacy page says which, for how long, and how to remove it: 30 days after a page is gone, at once when the owner asks.
- Search calls Ship and Ship calls Search, so both need keys from flisk-sh/secrets.
- We run a crawler, and strangers will write to us about it.
