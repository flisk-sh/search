# Privacy

This page says what this app stores and who it talks to. GEL first wrote it from what the code does; it is now kept by hand because its two numbers are stored in Durable Objects, which GEL's generator does not read.

## What is stored

Two numbers: a count of MCP tool calls, and how much of its free Workers AI share the site used today (one number for everybody, replaced each day). Each time the MCP server runs one of its tools, the service adds one to a total for that tool, kept in Cloudflare Durable Object storage. It stores the tool's name and the number, and nothing about the call: no query, IP address, arguments or result. Requests from the web page and the JSON API are not counted. The total is public at /api/count.

### Topics

The page turns your search into one word from a fixed list, such as "space" or "food", or into nothing. It compares whole words with the list. No model reads your search. When you leave the page, that word goes to analytics.flisk.si with the message about scrolling that is sent anyway. What you typed does not go with it, and a search that matches nothing leaves no trace. Analytics counts how many different people met a word on one day. From 5 people on, that number is public on [trends.flisk.si](https://trends.flisk.si). It is stored without your town, country, browser or the time ([its privacy page](https://github.com/flisk-sh/analytics/blob/main/PRIVACY.md)).

Nothing is sent when your browser sends Do Not Track or Global Privacy Control. A search with a word about health, religion, politics, sex, violence, drugs or money trouble gives nothing. The list is in [src/topics.js](src/topics.js).

## Cookies

Not found in the code.

## Other services

The code calls or loads these hosts:

- analytics.flisk.si
- export.arxiv.org
- flisk.sh (a script: flisk.sh/a.js)
- flisk.si (a script: flisk.si/assets/bar.js)
- raw.githubusercontent.com (the typeface Flisk Sans; its stylesheet comes from flisk.si)
- html.duckduckgo.com

Fonts: the typeface, Flisk Sans, loads from GitHub (raw.githubusercontent.com, with its stylesheet from flisk.si), so GitHub receives your IP address. The Flisk bar loads its fonts from flisk.si.

## Signing in

Not found in the code.

## What is public

Not found in the code.

## Contact

Questions or a request to remove your data: open an issue at https://github.com/flisk-sh/search/issues.

Last generated: 2026-12-20
