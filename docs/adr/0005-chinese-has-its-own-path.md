# 0005. Chinese has its own path

- Status: proposed
- Date: 2026-12-26

## Context

The site speaks nine languages, and the address of each was `/?lang=xx`. The owner asked for Chinese under `/zh/`, as chat.flisk.si already has it.

## Decision

- `/zh/` is the Chinese home page. `/zh` redirects to it. `hreflang`, the canonical link, the language menu and `robots.txt` name `/zh/`.
- `/?lang=zh` keeps working and names `/zh/` as its canonical address, so old links do not break. Results stay at `/?q=…&lang=zh`.
- The path always wins over the cookie and the browser. Everything else in ADR 0003 stays, and `/` still follows the browser with English as the default.
- The other languages keep `/?lang=xx`. `homePath()` in `src/i18n.js` is the one place to change when another one moves.
