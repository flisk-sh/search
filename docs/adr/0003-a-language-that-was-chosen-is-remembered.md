# 0003. A language that was chosen is remembered

- Status: accepted by the owner on 2026-12-26, with [ADR-0016 of the organisation](https://github.com/flisk-sh/.github/blob/main/docs/adr/0016-the-browser-picks-the-language-the-country-picks-the-cities.md)
- Date: 2026-12-26

## Context

The home page already followed the browser's language. "English" in the language menu led to `/`, which follows the browser, so a visitor with a
German browser could not get English there. A choice was lost on the next visit. The example search was "coffee near Ljubljana" for everybody, and
the search bar inside Flisk Maps was always English.

## Decision

- A click in the language menu is kept in the `flisk_lang` cookie for a year: the language code, nothing else. English is asked for by name, `/?lang=en`.
- The order is `?lang=`, the cookie, the browser, English. The country is never used for the language.
- The example search names the main city of the visitor's country (`src/main-city.js`). With no known country there is no example.
- Dutch joins the eight languages. `/embed` speaks the language that the map asks for with `?lang=`.
- The home page names the address of every language (`hreflang`), and `robots.txt` allows exactly those addresses. `/?lang=de&q=` stays closed to crawlers.

## Consequences

- The home page is `private` in caches, because it depends on the visitor.
- `src/main-city.js` is a copy made from the list in flisk-sh/maps. When the main city of a country changes there, change it here.
