-- The database of search.flisk.si: who has which key, and how many calls were made on a day (docs/adr/0007). The deploy applies this file
-- each time, so it only creates what is missing. No question, address of a visitor or name of a person is in it.
-- Every name starts with search_, because the database may be shared with another product. The comments leave it out.

-- A key of the API. Only its hash is kept: the key itself is shown once. user_id is GitHub's number for the account.
CREATE TABLE IF NOT EXISTS search_keys (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  last4 TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used TEXT
);
CREATE INDEX IF NOT EXISTS search_keys_user ON search_keys(user_id);

-- Calls on one day (UTC) with one key. key_id is 'console' for questions tried in the cabinet. A removed key keeps its rows, so that a new
-- key does not start the day again. Rows go away after 31 days.
CREATE TABLE IF NOT EXISTS search_usage (
  day TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  key_id TEXT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, key_id)
);
CREATE INDEX IF NOT EXISTS search_usage_day ON search_usage(day);

-- All calls of a day together.
CREATE TABLE IF NOT EXISTS search_days (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL
);

-- The index of our own (docs/adr/0008): the sites it reads. `prefix` is the start of every address that belongs to the site, such as
-- https://maps.flisk.si/. `map_at` is when its list of pages is looked for next. `has_map` is 0 when it has no sitemap and links are followed.
-- An app on Ship (kind 'app') has Ship's id of it. One that `sleeps` is read only for a while after
-- `live_at`, when Ship said that it is up: asleep it cannot answer.
CREATE TABLE IF NOT EXISTS search_sites (
  id INTEGER PRIMARY KEY,
  prefix TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  added_at TEXT NOT NULL,
  map_at TEXT NOT NULL,
  has_map INTEGER NOT NULL DEFAULT 0,
  app_id TEXT UNIQUE,
  sleeps INTEGER NOT NULL DEFAULT 0,
  live_at TEXT
);

-- Whose site it is: GitHub's number of the account, and how we know (proof 'ship': Ship said so). One site can have several owners.
CREATE TABLE IF NOT EXISTS search_owners (
  user_id INTEGER NOT NULL,
  site_id INTEGER NOT NULL,
  proof TEXT NOT NULL,
  proven_at TEXT NOT NULL,
  PRIMARY KEY (user_id, site_id)
);
CREATE INDEX IF NOT EXISTS search_owners_site ON search_owners(site_id);

-- A site that a person added, and the code that proves it is theirs. It is in `sites` and `owners` once the proof was found. `check_at` is
-- when the proof is looked for again, and `misses` how many times in a row it was not there.
CREATE TABLE IF NOT EXISTS search_claims (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  prefix TEXT NOT NULL,
  code TEXT NOT NULL,
  added_at TEXT NOT NULL,
  check_at TEXT,
  misses INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, prefix)
);
CREATE INDEX IF NOT EXISTS search_claims_check ON search_claims(check_at);

-- The sitemap that the owner of a site named. Without one, robots.txt or /sitemap.xml says.
CREATE TABLE IF NOT EXISTS search_site_maps (
  site_id INTEGER PRIMARY KEY,
  url TEXT NOT NULL
);

-- A page of such a site. `state` is waiting, in or out, and `reason` says why it is out. The text is there while the page is in, and
-- of a duplicate, which takes the place of the other one when that leaves.
-- `failing_since` is the first of the readings in a row that failed: after 30 days the page is forgotten.
CREATE TABLE IF NOT EXISTS search_pages (
  id INTEGER PRIMARY KEY,
  site_id INTEGER NOT NULL,
  url TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'waiting',
  reason TEXT,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  lang TEXT,
  published_at TEXT,
  hash TEXT,
  read_at TEXT,
  next_at TEXT NOT NULL,
  failing_since TEXT
);
CREATE INDEX IF NOT EXISTS search_pages_site ON search_pages(site_id);
CREATE INDEX IF NOT EXISTS search_pages_next ON search_pages(next_at);
CREATE INDEX IF NOT EXISTS search_pages_hash ON search_pages(hash);

-- The words of the pages that are in. SQLite does not keep them the same as `pages` by itself: src/pages.js does.
CREATE VIEW IF NOT EXISTS search_pages_in AS SELECT id, title, description, body FROM search_pages WHERE state = 'in';
CREATE VIRTUAL TABLE IF NOT EXISTS search_page_words USING fts5(title, description, body, content='search_pages_in', content_rowid='id', tokenize='unicode61 remove_diacritics 2');

-- What a page is about, as numbers of a model (src/meaning.js): one bit of each for a quick look, and the numbers themselves, both in base64.
-- `hash` is that of the text they were made from.
CREATE TABLE IF NOT EXISTS search_vectors (
  page_id INTEGER PRIMARY KEY,
  hash TEXT NOT NULL,
  bits TEXT NOT NULL,
  nums TEXT NOT NULL
);

-- Tokens of other Flisk services that were used, until they end: each may change something once (src/services.js).
CREATE TABLE IF NOT EXISTS search_service_tokens (
  jti TEXT PRIMARY KEY,
  exp INTEGER NOT NULL
);
