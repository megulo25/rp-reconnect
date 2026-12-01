-- Marks an edit that was later reverted (id of the revert's activity entry).
ALTER TABLE activity ADD COLUMN reverted_by INTEGER;

-- Local development only: file versions per save, so reverts can be tried
-- without GitHub history.
CREATE TABLE local_history (
  commit_sha TEXT NOT NULL,
  path TEXT NOT NULL,
  before TEXT, -- base64, NULL if the file didn't exist
  after TEXT NOT NULL,
  PRIMARY KEY (commit_sha, path)
);
