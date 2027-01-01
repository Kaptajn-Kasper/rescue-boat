-- Whether both players start at the same time
ALTER TABLE battle ADD COLUMN live INTEGER NOT NULL DEFAULT 0;
-- The next battle between the same two
ALTER TABLE battle ADD COLUMN rematch_id TEXT;
