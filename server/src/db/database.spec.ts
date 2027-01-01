import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, schemaVersion } from './database.ts';

describe('openDatabase', () => {
  let dir: string;
  let migrations: string;
  let open: DatabaseSync[];

  const add = (name: string, sql: string) => writeFileSync(join(migrations, name), sql);
  const start = () => {
    const db = openDatabase(join(dir, 'data'), migrations);
    open.push(db);
    return db;
  };
  const stop = () => open.splice(0).forEach((db) => db.close());

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rescue-boat-'));
    migrations = join(dir, 'migrations');
    mkdirSync(migrations);
    open = [];
  });
  afterEach(() => {
    stop();
    rmSync(dir, { recursive: true });
  });

  it('runs each migration once and keeps the data', () => {
    add('001-first.sql', 'CREATE TABLE a (x); INSERT INTO a VALUES (1);');
    start();
    stop();
    add('002-second.sql', 'ALTER TABLE a ADD COLUMN y;');
    const db = start();
    expect(schemaVersion(db)).toBe(2);
    expect({ ...db.prepare('SELECT * FROM a').get() }).toEqual({ x: 1, y: null });
  });

  it('copies an existing database before changing it', () => {
    const backup = () => join(dir, 'data', 'before-migration.db');
    add('001-first.sql', 'CREATE TABLE a (x);');
    start();
    stop();
    expect(existsSync(backup())).toBe(false);

    for (const version of [1, 2]) {
      add(`00${version + 1}-more.sql`, `CREATE TABLE t${version} (x);`);
      start();
      stop();
      const copy = new DatabaseSync(backup());
      expect(schemaVersion(copy)).toBe(version);
      copy.close();
    }
  });

  it('undoes a migration that fails half-way', () => {
    add('001-first.sql', 'CREATE TABLE a (x);');
    add('002-broken.sql', 'CREATE TABLE b (x); INSERT INTO missing VALUES (1);');
    expect(start).toThrow('002-broken.sql');

    rmSync(join(migrations, '002-broken.sql'));
    const db = start();
    expect(schemaVersion(db)).toBe(1);
    expect(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'b'").get()).toBeUndefined();
  });

  it('opens a database from a newer version', () => {
    add('001-first.sql', 'CREATE TABLE a (x);');
    add('002-second.sql', 'CREATE TABLE b (x);');
    start();
    stop();
    rmSync(join(migrations, '002-second.sql'));
    expect(schemaVersion(start())).toBe(2);
  });

  it('refuses gaps in the numbering', () => {
    add('002-second.sql', 'CREATE TABLE b (x);');
    expect(start).toThrow('expected number 1');
  });

  it('enforces foreign keys', () => {
    expect({ ...start().prepare('PRAGMA foreign_keys').get() }).toEqual({ foreign_keys: 1 });
  });
});

describe('migrations', () => {
  it('can all be run on a new database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rescue-boat-'));
    openDatabase(dir, join(import.meta.dirname, '../../migrations')).close();
    rmSync(dir, { recursive: true });
  });
});
