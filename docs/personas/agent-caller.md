---
title: Persona: agent-caller
status: active
---

# Persona: agent-caller

## Who

Dana Okafor, 29, a backend engineer who wires an AI coding agent to MCP and HTTP search tools so the agent can look things up while she works. She rarely reads the full result page; the agent does, and she only sees the short answer it writes back.

## Goal

Get the one correct page for a terse query in the first few results, so the agent can cite an official source, copy an exact command, or confirm a version, without spending tokens on noise.

## How they type

- Terse keyword strings with no question words: "ECONNRESET cloudflare workers", "claude code hooks".
- Brand-new or recently renamed product names and commands: "flisk up", "bun test watch mode".
- Exact error strings and identifiers copied from logs, sometimes with the quotes kept in: "ErrImagePull back-off pulling image".

## What a good page looks like

- The official docs or the project's own repo page in the top 3 web results, with the exact command or error explanation visible in the snippet.
- A clear version or date marker on release and install pages, so the agent can tell current from old.
- For local or place queries, a places panel with the actual business or venue, not a directory listing of similar names.

## What ruins it

- Scraped mirror and copy sites that reproduce the docs with wrong commands, ranking above the official source.
- Results that match the words but not the product: a same-named unrelated tool, or an error string from a different runtime.
- Pages with no date on release or pricing content, presented as if current.
