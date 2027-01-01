import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Battle, ErrorCode, Invitation, MadeBattle } from '@rescue-boat/shared';
import { fits, makeSea, openSea, peopleOn, solve } from '@rescue-boat/shared/sea';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BATTLE_LIFETIME, buildApp } from './app.ts';
import { COUNTDOWN, GRACE, TIME_LIMIT } from './battles.ts';
import { migrate } from './db/database.ts';
import { Store } from './db/store.ts';
import { Live } from './live.ts';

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
    expect(await bo.ask<Invitation>('POST', `/${id}/look`, { secret })).toEqual({ from: 'Anna', level: 'calm', live: false });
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
    const expected = { name: 'Anna', done: false, here: false, ready: false };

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
    const { you, sea } = await anna.ask('POST', `/${id}/start`);
    const latest = solve(openSea(sea!)).slice(0, 2); // Seas are random, and this always fits
    expect(you.endsAt).toBe(now + TIME_LIMIT);
    await anna.ask('PUT', `/${id}/route`, { route: [3] });
    now += TIME_LIMIT + GRACE;
    await anna.ask('PUT', `/${id}/route`, { route: latest });
    now += 1;
    expect(await anna.fail('PUT', `/${id}/route`, { route: [] })).toBe('409 time-up');
    expect(await anna.fail('POST', `/${id}/done`, { route: [] })).toBe('409 time-up');
    const end = await anna.ask('GET', `/${id}`);
    expect(end.you.state).toBe('done');
    expect(end.you.result).toMatchObject({ route: latest, time: 180 });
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

  describe('live', () => {
    /** Listens to the battle as the page does. */
    class Listener {
      views: Battle[] = [];
      private readonly stop = new AbortController();
      closed: Promise<unknown> = Promise.resolve();

      async open(who: Visitor): Promise<this> {
        const { port } = app.server.address() as { port: number };
        const response = await fetch(`http://127.0.0.1:${port}/api/battles/${id}/events`, {
          headers: { cookie: who.cookie }, signal: this.stop.signal,
        });
        expect(response.headers.get('content-type')).toBe('text/event-stream');
        expect(response.headers.get('cache-control')).toBe('no-store');
        this.closed = (async () => {
          let text = '';
          for await (const part of response.body!.pipeThrough(new TextDecoderStream())) {
            text += part;
            const events = text.split('\n\n');
            text = events.pop()!;
            for (const event of events) if (event.startsWith('data: ')) this.views.push(JSON.parse(event.slice(6)) as Battle);
          }
        })().catch(() => undefined);
        await this.until((view) => !!view);
        return this;
      }
      close() {
        this.stop.abort();
        return this.closed;
      }
      until(test: (latest: Battle) => boolean) {
        return vi.waitFor(() => expect(test(this.views.at(-1)!)).toBe(true));
      }
    }
    const ready = (who: Visitor, yes = true) => who.ask('POST', `/${id}/ready`, { ready: yes });
    let a: Listener;
    let b: Listener;

    beforeEach(async () => {
      await app.listen({ host: '127.0.0.1', port: 0 });
      ({ id, secret } = await anna.ask<MadeBattle>('POST', '', { name: 'Anna', level: 'calm', live: true }));
      a = await new Listener().open(anna);
      await join2();
      b = await new Listener().open(bo);
    });
    afterEach(() => Promise.all([a.close(), b.close()]));

    it('starts for both when both are ready, and shows how many people the other has', async () => {
      await a.until((view) => view.other?.here === true);
      expect(await anna.fail('POST', `/${id}/start`)).toBe('400 bad-request');
      await ready(anna);
      await b.until((view) => view.other?.ready === true && view.you.state === 'waiting');

      const starting = await ready(bo);
      expect(starting.you).toMatchObject({ state: 'starting', startsAt: now + COUNTDOWN });
      expect(starting.sea).toBeUndefined();
      await a.until((view) => view.you.startsAt === now + COUNTDOWN);
      expect(await bo.fail('PUT', `/${id}/route`, { route: [] })).toBe('400 bad-request');

      now += COUNTDOWN;
      const { sea, you } = await anna.ask('GET', `/${id}`);
      expect(you.endsAt).toBe(now + TIME_LIMIT);
      await anna.ask('PUT', `/${id}/route`, { route: [3] });
      await b.until((view) => view.other?.people === sea!.spots[3]!.people);
      const { other } = b.views.at(-1)!;
      expect(other).toEqual({ name: 'Anna', done: false, here: true, ready: true, people: other!.people });

      await anna.ask('POST', `/${id}/done`, { route: [3] });
      await bo.ask('POST', `/${id}/done`, { route: [] });
      await a.until((view) => view.winner === 'you');
      await b.until((view) => view.winner === 'other');
    });

    it('only counts as ready with the page open', async () => {
      await ready(anna);
      await a.close();
      await b.until((view) => view.other?.here === false && !view.other.ready);
      expect((await ready(bo)).you.state).toBe('waiting');
      expect(await anna.fail('POST', `/${id}/ready`, { ready: true })).toBe('409 not-connected');

      await ready(bo, false);
      a = await new Listener().open(anna);
      expect((await ready(anna)).you.state).toBe('waiting');
      expect((await ready(bo)).you.state).toBe('starting');
    });

    it('gives the same two one rematch', async () => {
      expect(await anna.fail('POST', `/${id}/rematch`)).toBe('400 bad-request');
      await ready(anna);
      await ready(bo);
      now += COUNTDOWN + TIME_LIMIT + GRACE + 1;
      const made = await bo.ask<{ id: string }>('POST', `/${id}/rematch`);
      await a.until((view) => view.rematch === made.id);
      expect(await anna.ask('POST', `/${id}/rematch`)).toEqual(made);
      const next = await anna.ask('GET', `/${made.id}`);
      expect(next).toMatchObject({ live: true, level: 'calm', you: { name: 'Anna', state: 'waiting' }, other: { name: 'Bo' } });
    });

    it('is closed to others, and ends when the server stops', async () => {
      expect(await new Visitor().fail('GET', `/${id}/events`)).toBe('404 not-found');
      await app.close();
      await Promise.all([a.closed, b.closed]);
    });

    it('limits the connections of one player', async () => {
      const more = await Promise.all(Array.from({ length: 9 }, () => new Listener().open(anna)));
      expect(await anna.fail('GET', `/${id}/events`)).toBe('429 too-many-requests');
      await Promise.all(more.map((one) => one.close()));
    });
  });

  it('leaves the database alone once the server stops', async () => {
    await join2();
    const store = new Store(db);
    const live = new Live(store, () => now);
    const browser = () => Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() });
    const [one, two, late] = [browser(), browser(), browser()];
    const players = store.battle(id)!.entries.map(({ player }) => player);
    live.connect(id, players[0]!, one as unknown as ServerResponse);
    live.connect(id, players[1]!, two as unknown as ServerResponse);
    live.close();
    const read = vi.spyOn(store, 'battle');
    one.emit('close');
    two.emit('close');
    live.connect(id, players[0]!, late as unknown as ServerResponse);
    expect(read).not.toHaveBeenCalled();
    for (const { end } of [one, two, late]) expect(end).toHaveBeenCalledOnce();
  });

  it('tells about changes that only time makes', async () => {
    await join2();
    const { you } = await anna.ask('POST', `/${id}/start`);
    const store = new Store(db);
    vi.useFakeTimers({ now });
    try {
      const player = store.battle(id)!.entries[1]!.player;
      const response = Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() });
      const live = new Live(store, Date.now);
      live.connect(id, player, response as unknown as ServerResponse);
      const last = () => JSON.parse((response.write.mock.lastCall![0] as string).slice(6)) as Battle;
      expect(last().other?.done).toBe(false);
      vi.advanceTimersByTime(you.endsAt! - now);
      response.write('data: {}');
      vi.advanceTimersByTime(GRACE + 100);
      expect(last().other?.done).toBe(true);
      live.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
