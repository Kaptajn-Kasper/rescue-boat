-- A browser that has taken part in a battle
CREATE TABLE player (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE battle (
  id TEXT PRIMARY KEY,
  link_hash TEXT NOT NULL,
  -- The whole sea, so that a change to the rules doesn't change a battle under way
  sea TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX battle_created ON battle (created_at);

-- Place 1 made the battle, place 2 joined it
CREATE TABLE entry (
  battle_id TEXT NOT NULL REFERENCES battle ON DELETE CASCADE,
  place INTEGER NOT NULL CHECK (place IN (1, 2)),
  player_id TEXT NOT NULL REFERENCES player,
  name TEXT NOT NULL,
  started_at INTEGER,
  done_at INTEGER,
  route TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (battle_id, place),
  UNIQUE (battle_id, player_id)
) STRICT;
CREATE INDEX entry_player ON entry (player_id);
