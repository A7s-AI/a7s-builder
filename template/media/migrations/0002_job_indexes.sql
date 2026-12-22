-- Only actionable jobs participate in the scheduled sweep. Manual review is separate.
CREATE INDEX IF NOT EXISTS starter_media_due_active ON starter_media_jobs(next_at)
  WHERE status IN ('reserving', 'queued', 'processing', 'settling', 'releasing');

CREATE INDEX IF NOT EXISTS starter_media_purge ON starter_media_jobs(created_at)
  WHERE json_array_length(details, '$.pendingKeys') > 0 OR json_array_length(details, '$.stagedKeys') > 0;

CREATE INDEX IF NOT EXISTS starter_media_recent ON starter_media_jobs(created_at DESC, id DESC);

-- Keep succeeded files on starter_media_history, scoped to the requesting account.
CREATE INDEX IF NOT EXISTS starter_media_attention ON starter_media_jobs(created_at DESC)
  WHERE status IN ('failed', 'needs_review');
