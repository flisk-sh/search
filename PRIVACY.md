# Privacy

This page says what this app stores and who it talks to. GEL first wrote it from what the code does; it is now kept by hand because its two numbers are stored in Durable Objects, which GEL's generator does not read.

## What is stored

For everybody, two numbers: a count of MCP tool calls, and how much of its free Workers AI share the site used today (one number for everybody, replaced each day). Each time the MCP server runs one of its tools, the service adds one to a total for that tool, kept in Cloudflare Durable Object storage. It stores the tool's name and the number, and nothing about the call: no query, IP address, arguments or result. Requests from the web page and the JSON API are not counted. The total is public at /api/count.

### If you use the API or its cabinet

- GitHub's number for your account, next to each of your keys. Your name is only in the cookie of your own browser.
- For each key: the name you gave it, its last four characters, a hash (the key itself is not kept), when you made it and when it was last used.
- How many calls you made on each day, for each key, for 31 days.
- For each counted call, GitHub's number for your account and the time also go to [Flisk Usage](https://usage.flisk.si), another Flisk service. It keeps totals for each day for 13 months, and you see them on [platform.flisk.si](https://platform.flisk.si/usage). It does not get what you asked or which key you used. You can download or delete them on [account.flisk.si](https://account.flisk.si).

The database is shared with [Ranker](https://ranker.flisk.si), another Flisk product, in tables of its own. What you ask and which pages you read are never stored or logged. Removing a key deletes its row at once.

### Our own index

Search reads the public pages of Flisk's own sites ([src/own-sites.js](src/own-sites.js)) of apps on Flisk Ship whose owner lets Search find them, and of sites that people add in the cabinet. For such an app it keeps GitHub's number for the owner's account. When the app is deleted, or its owner turns that off, its pages leave the index at once and the results within minutes. Of each page it keeps the address, title, description, first 8,000 characters of text, language and date. A page that is gone or says `noindex` loses its text at the next reading, and its address goes after 30 days when it does not come back. Nothing about the people who search is in the index.

When you add a site, we keep its address, GitHub's number for your account, a code that proves the site is yours, how and when you proved it, and the sitemap you named. We ask Cloudflare's DNS service (cloudflare-dns.com) for the site's records to find the proof, and look again every 30 days. A model on Cloudflare Workers AI turns the text of each page into numbers that say what it is about, so that a question in other words finds it. Removing the site deletes all of this at once, and its pages too unless somebody else proved the same site. **Report** under a result opens a new issue on GitHub with the address of that page. It is public when you send it, and what you searched for is not in it.

### Topics

The page turns your search into one word from a fixed list, such as "space" or "food", or into nothing. It compares whole words with the list. No model reads your search. When you leave the page, that word goes to analytics.flisk.si with the message about scrolling that is sent anyway. What you typed does not go with it, and a search that matches nothing leaves no trace. Analytics counts how many different people met a word on one day. From 5 people on, that number is public on [trends.flisk.si](https://trends.flisk.si). It is stored without your town, country, browser or the time ([its privacy page](https://github.com/flisk-sh/analytics/blob/main/PRIVACY.md)).

Nothing is sent when your browser sends Do Not Track or Global Privacy Control. A search with a word about health, religion, politics, sex, violence, drugs or money trouble gives nothing. The list is in [src/topics.js](src/topics.js).

## When something breaks

If Search answers with an error, is very slow or refuses a request because of a limit, or if a script of one of its pages fails in your browser, it writes a row to traces.flisk.si: the first part of the path, what kind of error it was, the place in our code, the version of Search and, for an error on our server, the status, the time it took and a short message with quoted text, addresses, emails and keys taken out. It holds no name and no IP address, Search does not read what you typed into the page, and the row is deleted after 14 days.

## Cookies

- `flisk_lang`: the language you chose, for a year.
- `__Host-flisk_search`: your sign-in to the cabinet, for 30 days. `__Host-flisk_search_state` helps while you sign in, for 10 minutes. Searching needs neither.

## Other services

The code calls or loads these hosts:

- analytics.flisk.si
- export.arxiv.org
- flisk.sh (a script: flisk.sh/a.js)
- flisk.si (a script: flisk.si/assets/bar.js)
- raw.githubusercontent.com (the typeface Flisk Sans; its stylesheet comes from flisk.si)
- html.duckduckgo.com
- login.flisk.si (sign-in to the cabinet)
- usage.flisk.si (how many counted calls you made)
- cloudflare-dns.com (the name of a site whose page the API reads)
- the sites whose pages you ask the API to read. They see our robot, not you.
- inference.flisk.si, only when you ask the API for a written answer (`/v1/answer`). It gets your question, passages of the pages found and your GitHub number, to count your free answers. Flisk keeps neither the question nor the passages. On a busy day it sends the question and the passages, not your number, to a free model on openrouter.ai.

Pictures on a results page load from the sites that host them, and each receives your IP address: Wikimedia (lead pictures of Wikipedia articles) and the sites that videos on that page come from.

Fonts: the typeface, Flisk Sans, loads from GitHub (raw.githubusercontent.com, with its stylesheet from flisk.si), so GitHub receives your IP address. The Flisk bar loads its fonts from flisk.si.

**The microphone.** When you press it in a search box, a small page of [inference.flisk.si](https://inference.flisk.si) listens. It loads once into your browser (30 to 40 MB). From then on your browser turns your voice into words, and the sound stays on your device. Until it has loaded, or if your browser cannot run it, the sound goes to Inference and to Cloudflare Workers AI or Groq, and is not kept ([its privacy page](https://inference.flisk.si/privacy)). Search gets only the words, and only searches when you send them. Nothing of this loads if you do not press the microphone.

## Signing in

Only for the cabinet of the API. login.flisk.si signs you in with GitHub and tells us your GitHub name and number, never your password or email.

## What is public

Not found in the code.

## Contact

Questions or a request to remove your data: open an issue at https://github.com/flisk-sh/search/issues.

Last changed: 2026-12-28
