import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Route, SavedSea } from '@rescue-boat/shared/sea';

export interface EntryRecord {
  player: string;
  name: string;
  startedAt: number | null;
  doneAt: number | null;
  route: Route;
}

export interface BattleRecord {
  id: string;
  linkHash: string;
  sea: SavedSea;
  live: boolean;
  rematch: string | null;
  /** The one who made the battle comes first. */
  entries: EntryRecord[];
}

/** Everything the server asks the database. Takes and gives hashes, never the secrets themselves. */
export class Store {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** All of `work` happens, or nothing. `work` can't be async: others would get in between. */
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw e;
    }
  }

  isAnswering(): boolean {
    return this.all('SELECT count(*) AS n FROM battle').length === 1;
  }

  player(secretHash: string): string | undefined {
    return this.all('SELECT id FROM player WHERE secret_hash = ?', secretHash)[0]?.['id'] as string | undefined;
  }

  addPlayer(id: string, secretHash: string): void {
    this.run('INSERT INTO player (id, secret_hash) VALUES (?, ?)', id, secretHash);
  }

  addBattle(id: string, linkHash: string, sea: SavedSea, live: boolean, now: number): void {
    const { seed, level, fuel, spots } = sea;
    const saved = JSON.stringify({ seed, level, fuel, spots });
    this.run('INSERT INTO battle (id, link_hash, sea, live, created_at) VALUES (?, ?, ?, ?, ?)', id, linkHash, saved, Number(live), now);
  }

  addEntry(battle: string, place: 1 | 2, player: string, name: string): void {
    this.run('INSERT INTO entry (battle_id, place, player_id, name) VALUES (?, ?, ?, ?)', battle, place, player, name);
  }

  battle(id: string): BattleRecord | undefined {
    const row = this.all('SELECT link_hash, sea, live, rematch_id FROM battle WHERE id = ?', id)[0];
    if (!row) return undefined;
    const entries = this.all('SELECT * FROM entry WHERE battle_id = ? ORDER BY place', id).map((entry) => ({
      player: entry['player_id'] as string,
      name: entry['name'] as string,
      startedAt: entry['started_at'] as number | null,
      doneAt: entry['done_at'] as number | null,
      route: JSON.parse(entry['route'] as string) as Route,
    }));
    return {
      id,
      linkHash: row['link_hash'] as string,
      sea: JSON.parse(row['sea'] as string) as SavedSea,
      live: row['live'] === 1,
      rematch: row['rematch_id'] as string | null,
      entries,
    };
  }

  /** Newest first. */
  battlesOf(player: string): BattleRecord[] {
    return this.all(
      `SELECT battle.id FROM battle JOIN entry ON battle_id = battle.id
       WHERE player_id = ? ORDER BY created_at DESC, battle.rowid DESC LIMIT 20`,
      player
    ).map((row) => this.battle(row['id'] as string)!);
  }

  /** `time` can be a little ahead, for a countdown. */
  start(battle: string, player: string, time: number): void {
    this.run(
      'UPDATE entry SET started_at = ? WHERE battle_id = ? AND player_id = ? AND started_at IS NULL',
      time, battle, player
    );
  }

  setRematch(battle: string, rematch: string): void {
    this.run('UPDATE battle SET rematch_id = ? WHERE id = ?', rematch, battle);
  }

  saveRoute(battle: string, player: string, route: Route, doneAt: number | null): void {
    this.run(
      'UPDATE entry SET route = ?, done_at = ? WHERE battle_id = ? AND player_id = ?',
      JSON.stringify(route), doneAt, battle, player
    );
  }

  /** Also forgets the players who then have no battles. */
  deleteBattlesBefore(time: number): void {
    this.transaction(() => {
      this.run('DELETE FROM battle WHERE created_at < ?', time);
      this.run('DELETE FROM player WHERE id NOT IN (SELECT player_id FROM entry)');
    });
  }

  private all(sql: string, ...values: SQLInputValue[]) {
    return this.db.prepare(sql).all(...values);
  }

  private run(sql: string, ...values: SQLInputValue[]): void {
    this.db.prepare(sql).run(...values);
  }
}
