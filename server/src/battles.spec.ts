import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Battle, ErrorCode, Invitation, MadeBattle } from '@rescue-boat/shared';
import { fits, makeSea, openSea, peopleOn, solve } from '@rescue-boat/shared/sea';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BATTLE_LIFETIME, buildApp } from './app.ts';
import { GRACE, TIME_LIMIT } from './battles.ts';
import { migrate } from './db/database.ts';

const ORIGIN = 'https://example.com';
let db: DatabaseSync;
let app: ReturnType<typeof buildApp>;
let now: number;

/** A browser, keeping its cookie between requests. */
class Visitor {
  cookie = '';

  async send(method: 'GET' | 'POST' | 'PUT', path: string, body?: object, origin = ORIGIN) {
    const response = await app.inject({
      method, url: `/api/battles${path}`, headers: { origin, cookie: this.cookie }, ...(body && { payload: body }),
    });
    const set = response.cookies.find((c) => c.name === '__Host-player');
    if (set) this.cookie = `${set.name}=${set.value}`;
    return response;
  }
  async ask<T = Battle>(method: 'GET' | 'POST' | 'PUT', path: string, body?: object): Promise<T> {
    const response = await this.send(method, path, body);
    if (response.statusCode >= 300) throw new Error(`${path}: ${response.statusCode} ${response.body}`);
    return (response.body ? response.json() : undefined) as T;
  }
  /** Status and code of a request that has to fail. */
  async fail(method: 'GET' | 'POST' | 'PUT', path: string, body?: object, origin = ORIGIN): Promise<string> {
    const response = await this.send(method, path, body, origin);
    if (response.statusCode < 300) throw new Error(`${path} succeeded`);
    return `${response.statusCode} ${response.json<{ error: ErrorCode }>().error}`;
  }
}

describe('battles', () => {
  let anna: Visitor;
  let bo: Visitor;
  let id: string;
  let secret: string;

  beforeEach(async () => {
    now = Date.UTC(2027, 0, 5, 12);
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db, join(import.meta.dirname, '../migrations'), '');
    app = buildApp({ db, origin: ORIGIN, clock: () => now });
    anna = new Visitor();
    bo = new Visitor();
    ({ id, secret } = await anna.ask<MadeBattle>('POST', '', { name: ' Anna ', level: 'calm' }));
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const join2 = () => bo.ask('POST', `/${id}/join`, { secret, name: 'Bo' });
  /** Starts, and finishes after some seconds. */
  const play = async (who: Visitor, route: readonly number[], seconds: number) => {
    await who.ask('POST', `/${id}/start`);
    now += seconds * 1000;
    return who.ask('POST', `/${id}/done`, { route });
  };

  it('is won by the one who rescues most', async () => {
    expect(await bo.ask<Invitation>('POST', `/${id}/look`, { secret })).toEqual({ from: 'Anna', level: 'calm' });
    await join2();
    const { sea } = await anna.ask('POST', `/${id}/start`);
    const best = solve(openSea(sea!));
    const waiting = await anna.ask('POST', `/${id}/done`, { route: best });
    expect(waiting.winner).toBeUndefined();

    const end = await play(bo, best.slice(0, 2), 5);
    expect(end.winner).toBe('other');
    expect(end.other?.result?.people).toBe(peopleOn(openSea(sea!), best));
    expect((await anna.ask('GET', `/${id}`)).winner).toBe('you');
  });

  it('goes to the fastest if they rescue equally many, and then to nobody', async () => {
    await join2();
    await play(anna, [3], 20);
    const end = await play(bo, [3], 19.5);
    expect([end.you.result?.time, end.other?.result?.time, end.winner]).toEqual([20, 20, 'nobody']);

    ({ id, secret } = await anna.ask<MadeBattle>('POST', '', { name: 'Anna', level: 'calm' }));
    await join2();
    await play(anna, [3], 20);
    expect((await play(bo, [3], 19)).winner).toBe('you');
  });

  it('hides the sea until the player has started, and the other result until both are done', async () => {
    await join2();
    await anna.ask('POST', `/${id}/start`);
    await anna.ask('PUT', `/${id}/route`, { route: [3] });
    const expected = { name: 'Anna', done: false };

    const before = await bo.send('GET', `/${id}`);
    expect(before.json<Battle>().sea).toBeUndefined();
    expect(before.body).not.toContain('seed');
    expect(before.json<Battle>().other).toEqual(expected);

    await anna.ask('POST', `/${id}/done`, { route: [3] });
    for (const view of [await bo.ask('GET', `/${id}`), await bo.ask('POST', `/${id}/start`)]) {
      expect(view.other).toEqual({ ...expected, done: true });
      expect(view.winner).toBeUndefined();
    }
    const list = await bo.ask<Battle[]>('GET', '');
    expect(list.map((b) => [b.id, b.other, b.sea])).toEqual([[id, { ...expected, done: true }, undefined]]);
  });

  it('counts the latest route when time runs out', async () => {
    await join2();
    const { you } = await anna.ask('POST', `/${id}/start`);
    expect(you.endsAt).toBe(now + TIME_LIMIT);
    await anna.ask('PUT', `/${id}/route`, { route: [3] });
    now += TIME_LIMIT + GRACE;
    await anna.ask('PUT', `/${id}/route`, { route: [4, 3] });
    now += 1;
    expect(await anna.fail('PUT', `/${id}/route`, { route: [] })).toBe('409 time-up');
    expect(await anna.fail('POST', `/${id}/done`, { route: [] })).toBe('409 time-up');
    const end = await anna.ask('GET', `/${id}`);
    expect(end.you.state).toBe('done');
    expect(end.you.result).toMatchObject({ route: [4, 3], time: 180 });
  });

  it('gives no more time to those who start again', async () => {
    const first = await anna.ask('POST', `/${id}/start`);
    now += 60_000;
    expect((await anna.ask('POST', `/${id}/start`)).you.endsAt).toBe(first.you.endsAt);
    await anna.ask('POST', `/${id}/done`, { route: [3] });
    expect(await anna.fail('PUT', `/${id}/route`, { route: [4] })).toBe('409 time-up');
  });

  it('refuses impossible routes', async () => {
    expect(await anna.fail('PUT', `/${id}/route`, { route: [3] })).toBe('400 bad-request'); // Not started
    const { sea } = await anna.ask('POST', `/${id}/start`);
    const everyone = sea!.spots.map((_, spot) => spot).slice(1);
    expect(fits(openSea(sea!), everyone)).toBe(false);
    for (const route of [everyone, [0], [3, 3], [99], ['a'], null]) {
      expect(await anna.fail('PUT', `/${id}/route`, { route: route as number[] })).toBe('400 bad-request');
      expect(await anna.fail('POST', `/${id}/done`, { route: route as number[] })).toBe('400 bad-request');
    }
  });

  it('has room for one friend, who can press twice', async () => {
    await join2();
    expect((await join2()).you.name).toBe('Bo');
    expect((await anna.ask('POST', `/${id}/join`, { secret, name: 'X' })).you.name).toBe('Anna');
    const third = new Visitor();
    expect(await third.fail('POST', `/${id}/look`, { secret })).toBe('409 battle-full');
    expect(await third.fail('POST', `/${id}/join`, { secret, name: 'Third' })).toBe('409 battle-full');
    expect(third.cookie).toBe('');
  });

  it("doesn't exist to others, or with a wrong link", async () => {
    await join2();
    const third = new Visitor();
    await third.ask('POST', '', { name: 'Third', level: 'calm' });
    for (const who of [new Visitor(), third]) {
      expect(await who.fail('GET', `/${id}`)).toBe('404 not-found');
      expect(await who.fail('POST', `/${id}/start`)).toBe('404 not-found');
      expect(await who.fail('PUT', `/${id}/route`, { route: [] })).toBe('404 not-found');
      expect(await who.fail('POST', `/${id}/done`, { route: [] })).toBe('404 not-found');
      expect(await who.fail('POST', `/${id}/look`, { secret: 'wrong' })).toBe('404 not-found');
      expect(await who.fail('POST', `/${id}/join`, { secret: 'wrong', name: 'X' })).toBe('404 not-found');
    }
    expect(await new Visitor().ask('GET', '')).toEqual([]);
  });

  it('only takes changes from its own pages, and sensible names', async () => {
    expect(await anna.fail('POST', `/${id}/start`, undefined, 'https://evil.example')).toBe('403 not-allowed');
    for (const body of [{ name: '  ', level: 'calm' }, { name: 'x'.repeat(21), level: 'calm' }, { name: 'A', level: 'today' }]) {
      expect(await anna.fail('POST', '', body)).toBe('400 bad-request');
    }
  });

  it('limits how many battles somebody can make', async () => {
    let last = '';
    for (let i = 0; i < 30; i++) {
      const response = await anna.send('POST', '', { name: 'Anna', level: 'calm' });
      if (response.statusCode !== 201) last = `${response.statusCode} ${response.json<{ error: string }>().error}`;
    }
    expect(last).toBe('429 too-many-requests');
  });

  it('is unchanged by new rules', async () => {
    const { sea } = await anna.ask('POST', `/${id}/start`);
    expect(openSea(sea!)).toEqual(makeSea(sea!.seed, 'calm'));
    const moved = { ...sea!, fuel: 1 };
    db.prepare('UPDATE battle SET sea = ?').run(JSON.stringify(moved));
    expect((await anna.ask('GET', `/${id}`)).sea?.fuel).toBe(1);
  });

  it('is deleted after 30 days, with its players', async () => {
    await join2();
    const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.['n'];
    const restart = async () => {
      const again = buildApp({ db, origin: ORIGIN, clock: () => now });
      await again.ready();
      await again.close();
    };
    now += BATTLE_LIFETIME;
    await restart();
    expect([count('battle'), count('entry'), count('player')]).toEqual([1, 2, 2]);
    now += 1;
    await restart();
    expect([count('battle'), count('entry'), count('player')]).toEqual([0, 0, 0]);
  });
});
