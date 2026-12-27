# 0006. The search bar inside Maps is not counted as a visit

- Status: accepted
- Date: 2026-12-27
- From [Analytics ADR 0021](https://github.com/flisk-sh/analytics/blob/main/docs/adr/0021-five-points-less-bounce-on-ten-sites.md), whose scores the owner approved

## Context

`/embed` is the small search bar that maps.flisk.si shows on its map. It loaded the Flisk Analytics script, so each person who opened Maps was also a visitor of Search with one page view. In the 30 days to December 27, 2026, 14:20 UTC, 14 of 49 visitors of Search were such people. Search had 62 visits and a bounce rate of 81%.

## Decision

`/embed` does not load the analytics script. Every other page does, as before.

## Considered options

- **Leave out `/embed` when Analytics reads the numbers.** Rejected: one more rule there for one page here, and the page would still send a request for nothing.

## Consequences

- **The numbers of Search change and nothing got better.** Fewer visitors and another bounce rate from the day this is live. To compare, leave `/embed` out on both sides.
- Clicks inside the bar are no longer in the click map. Maps still counts its own visits.
- The page loads one script less.
