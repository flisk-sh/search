# 0002. A second map answers when the first one is down

- Status: accepted (the owner released it on 2026-12-25)
- Date: 2026-12-25

## Context

Places come from Photon, a free service with no promise to stay up. On 2026-12-25 its server was down (it answered 521) and "coffee near Haarlem"
showed no places. Nominatim, OpenStreetMap's own geocoder, was already the fallback, but it was asked the visitor's words, and it has no kind of
place called coffee, beer or food.

The first fix (#138) guessed that Photon was refusing us for asking too often, and asked again. `/api/places?debug=1`, added then, showed the 521,
so #139 removed the second try.

## Decision

- When Photon fails, Nominatim is asked in its own word: coffee is `cafe`, beer is `pub`, food is `restaurant` (`MAP_WORD` in `src/places.js`).
- When Photon fails half-way and only a few places came back, Nominatim fills the rest. With some places already in hand, the page waits for it at
  most 1.5 seconds.
- Nominatim gets **one request per search, never the variants**. Its rule is one request a second, and answers are cached for a day.
- Places of another kind are left out: a canal with "beer" in its name is not an answer to "beer near Leiden".
- `/api/places?debug=1` says what each map was asked and what it answered. Read it before guessing at a cause.

## Options

| Option | Why (not) |
| --- | --- |
| **Nominatim with its own word** | Chosen. Free, no key, already in use. |
| Ask Photon again | A server that is down stays down, and the visitor waits. |
| A paid places API | Costs money and needs a key. |
| Our own Photon | Needs a server with a large disk that somebody looks after. |

## Consequences

- Only three words have a translation. Add one to `MAP_WORD` when a common question comes back empty.
- When both maps are down there are no places, and the answer is marked `degraded`.
