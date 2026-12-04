-- Per document: how many players answered and how many caught the guest's point.
-- No player ids, no IP addresses, no timestamps.
CREATE TABLE IF NOT EXISTS doc_counts (
  doc_id   TEXT PRIMARY KEY,
  answered INTEGER NOT NULL DEFAULT 0,
  caught   INTEGER NOT NULL DEFAULT 0
);
