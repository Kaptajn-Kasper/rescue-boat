import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Opens the database in `dataDir`, creating it if needed, and brings it up to date. */
export function openDatabase(dataDir: string, migrationsDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'rescue-boat.db'));
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migrate(db, migrationsDir, join(dataDir, 'before-migration.db'));
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

export function schemaVersion(db: DatabaseSync): number {
  return Number(db.prepare('PRAGMA user_version').get()?.['user_version']);
}

/**
 * Runs the migrations the database hasn't had yet, each in a transaction. An existing
 * database is first copied to `backupFile`, replacing the copy from last time.
 *
 * A database newer than the migrations is left alone: that is the previous version of the
 * app, back after a failed deploy (see migrations/README.md).
 */
export function migrate(db: DatabaseSync, migrationsDir: string, backupFile: string): void {
  const current = schemaVersion(db);
  const pending = readMigrations(migrationsDir).filter((m) => m.version > current);
  if (pending.length === 0) return;

  if (current > 0) {
    rmSync(backupFile, { force: true });
    db.prepare('VACUUM INTO ?').run(backupFile);
  }
  for (const { version, name, sql } of pending) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${version}; COMMIT`);
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw new Error(`Migration ${name} failed`, { cause: e });
    }
  }
}

function readMigrations(dir: string) {
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  return files.map((name, i) => {
    const version = i + 1;
    if (!name.startsWith(`${String(version).padStart(3, '0')}-`)) {
      throw new Error(`Migrations must be numbered without gaps: expected number ${version}, found ${name}`);
    }
    return { version, name, sql: readFileSync(join(dir, name), 'utf8') };
  });
}
