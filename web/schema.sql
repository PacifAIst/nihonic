-- Who asked when, for the limit of answers in 24 hours. who is a hash, see DbGate in worker/api.ts
CREATE TABLE IF NOT EXISTS asked (who TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS asked_who ON asked (who);
CREATE INDEX IF NOT EXISTS asked_at ON asked (at);
-- Answers reported with the flag button of the app from Google Play.
CREATE TABLE IF NOT EXISTS reports (at INTEGER NOT NULL, text TEXT NOT NULL);
