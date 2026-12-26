# 0004. A search becomes one word of a list, or nothing

Status: accepted, December 26, 2026. Follows [flisk-sh/trends ADR 0007](https://github.com/flisk-sh/trends/blob/main/docs/adr/0007-search-maps-and-library-count-one-topic-from-a-list.md), which has the reasons and the other options.

`src/topics.js` compares the whole words of a query with a list for each topic, in the Worker that has the query anyway. The topic with the most words wins. A draw is nothing, and so is a query with a word from the sensitive list, with an address, a handle or a long number, or with more than ten words. No model reads it. Nothing is stored or logged.

The word is in `data-flisk-topic` on `<html>`. The tracker sends it once, in the message about scrolling that goes out anyway when the page closes, and never with Do Not Track or Global Privacy Control. So there is no new request.

## Consequences

- A mistake in the list can show a wrong general word. It cannot show what somebody typed.
- The list is made by hand, so many searches give nothing, and a language without words gives nothing at all. We do not count how often nothing matched.
- Analytics has the same ids and drops every other. A new word needs both, and a look at what it could say about a person.
