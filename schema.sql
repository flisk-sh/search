-- The database of search.flisk.si: who has which key, and how many calls were made on a day (docs/adr/0007). The deploy applies this file
-- each time, so it only creates what is missing. No question, address of a visitor or name of a person is in it.

-- A key of the API. Only its hash is kept: the key itself is shown once. user_id is GitHub's number for the account.
CREATE TABLE IF NOT EXISTS keys (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  last4 TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used TEXT
);
CREATE INDEX IF NOT EXISTS keys_user ON keys(user_id);

-- Calls on one day (UTC) with one key. key_id is 'console' for questions tried in the cabinet. A removed key keeps its rows, so that a new
-- key does not start the day again. Rows go away after 31 days.
CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  key_id TEXT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, key_id)
);
CREATE INDEX IF NOT EXISTS usage_day ON usage(day);

-- All calls of a day together.
CREATE TABLE IF NOT EXISTS days (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL
);
