import { randomInt } from 'node:crypto';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  Battle, Battles, Invitation, Join, LinkSecret, MadeBattle, NewBattle, Ready, Rematch, SavedRoute,
} from '@rescue-boat/shared';
import { isPossible, makeSea, openSea, type Route } from '@rescue-boat/shared/sea';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import { COUNTDOWN, TIME_LIMIT, stateOf, viewOf } from './battles.ts';
import type { Store } from './db/store.ts';
import { ApiError } from './errors.ts';
import { Live } from './live.ts';
import { hash, newId, newSecret } from './secrets.ts';

/** `__Host-` makes browsers insist on HTTPS and on this exact site. */
const COOKIE = '__Host-player';
/** Longer than any battle lasts. */
const COOKIE_SECONDS = 60 * 24 * 3600;
const OF_ONE = { params: Type.Object({ id: Type.String({ maxLength: 50 }) }) };

/**
 * Battles between two players. A player is a browser with a secret cookie, which it gets when
 * it makes or joins a battle. To everyone else, the battle doesn't exist.
 */
export function battleRoutes(store: Store, clock: () => number): FastifyPluginAsyncTypebox {
  const live = new Live(store, clock);
  const playerOf = (request: FastifyRequest) => {
    const secret = request.cookies[COOKIE];
    return secret ? store.player(hash(secret)) : undefined;
  };
  /** Also gives a known browser its cookie again, so that it lasts. */
  const welcome = (request: FastifyRequest, reply: FastifyReply) => {
    const known = playerOf(request);
    const secret = known ? request.cookies[COOKIE]! : newSecret();
    const player = known ?? newId();
    if (!known) store.addPlayer(player, hash(secret));
    reply.setCookie(COOKIE, secret, {
      path: '/', httpOnly: true, secure: true, sameSite: 'strict', maxAge: COOKIE_SECONDS,
    });
    return player;
  };

  const find = (request: FastifyRequest<{ Params: { id: string } }>) => {
    const player = playerOf(request);
    const battle = player && store.battle(request.params.id);
    const entry = battle && battle.entries.find((e) => e.player === player);
    if (!player || !battle || !entry) throw new ApiError(404, 'not-found');
    return { player, battle, entry };
  };
  const findByLink = (id: string, secret: string) => {
    const battle = store.battle(id);
    if (!battle || battle.linkHash !== hash(secret)) throw new ApiError(404, 'not-found');
    return battle;
  };
  const show = (id: string, player: string) => viewOf(store.battle(id)!, player, clock(), live.presence(id));

  const save = (request: FastifyRequest<{ Params: { id: string } }>, route: Route, done: boolean) => {
    const { player, battle, entry } = find(request);
    const now = clock();
    const state = stateOf(entry, now);
    if (state === 'waiting' || state === 'starting') throw new ApiError(400, 'bad-request');
    if (state === 'done') throw new ApiError(409, 'time-up');
    if (!isPossible(openSea(battle.sea), route)) throw new ApiError(400, 'bad-request');
    store.saveRoute(battle.id, player, route, done ? Math.min(now, entry.startedAt! + TIME_LIMIT) : null);
    live.changed(battle.id);
    return player;
  };

  return async (app) => {
    app.addHook('preClose', async () => live.close());
    const limit = (max: number, timeWindow: string) => ({ rateLimit: { max, timeWindow } });

    app.get('/', { schema: { response: { 200: Battles } } }, async (request) => {
      const player = playerOf(request);
      const now = clock();
      return player ? store.battlesOf(player).map((battle) => viewOf(battle, player, now, live.presence(battle.id))) : [];
    });

    app.post(
      '/',
      { config: limit(30, '10 minutes'), schema: { body: NewBattle, response: { 201: MadeBattle } } },
      async (request, reply) => {
        const { name, level, live: together = false } = request.body;
        const id = newId();
        const secret = newSecret();
        store.transaction(() => {
          store.addBattle(id, hash(secret), makeSea(randomInt(1, 1e9), level), together, clock());
          store.addEntry(id, 1, welcome(request, reply), name.trim());
        });
        return reply.code(201).send({ id, secret });
      }
    );

    // Opening the link only looks. Chat apps do that too, to show a preview
    app.post(
      '/:id/look',
      { config: limit(60, '1 minute'), schema: { ...OF_ONE, body: LinkSecret, response: { 200: Invitation } } },
      async ({ params, body }) => {
        const { sea, live: together, entries } = findByLink(params.id, body.secret);
        if (entries.length > 1) throw new ApiError(409, 'battle-full');
        return { from: entries[0]!.name, level: sea.level as Invitation['level'], live: together };
      }
    );

    app.post(
      '/:id/join',
      { config: limit(30, '1 minute'), schema: { ...OF_ONE, body: Join, response: { 200: Battle } } },
      async (request, reply) => {
        const { params: { id }, body } = request;
        const view = store.transaction(() => {
          const { entries } = findByLink(id, body.secret);
          const known = playerOf(request);
          // Pressed twice, or their own battle
          if (known && entries.some((entry) => entry.player === known)) return show(id, known);
          if (entries.length > 1) throw new ApiError(409, 'battle-full');
          const player = welcome(request, reply);
          store.addEntry(id, 2, player, body.name.trim());
          return show(id, player);
        });
        live.changed(id);
        return view;
      }
    );

    app.get('/:id', { schema: { ...OF_ONE, response: { 200: Battle } } }, async (request) => {
      const { player, battle } = find(request);
      return show(battle.id, player);
    });

    // Server-sent events: the same as above, again at every change
    app.get('/:id/events', { schema: OF_ONE }, async (request, reply) => {
      const { player, battle } = find(request);
      live.checkRoom(battle.id, player);
      reply.hijack();
      reply.raw.writeHead(200, {
        ...(reply.getHeaders() as Record<string, string>), 'content-type': 'text/event-stream',
      });
      live.connect(battle.id, player, reply.raw);
    });

    app.post(
      '/:id/ready',
      { schema: { ...OF_ONE, body: Ready, response: { 200: Battle } } },
      async (request) => {
        const { player, battle, entry } = find(request);
        if (!battle.live) throw new ApiError(400, 'bad-request');
        if (entry.startedAt === null && live.setReady(battle.id, player, request.body.ready)) {
          const time = clock() + COUNTDOWN;
          store.transaction(() => battle.entries.forEach((e) => store.start(battle.id, e.player, time)));
        }
        live.changed(battle.id);
        return show(battle.id, player);
      }
    );

    app.post(
      '/:id/rematch',
      { config: limit(30, '10 minutes'), schema: { ...OF_ONE, response: { 200: Rematch } } },
      async (request) => {
        const { battle } = find(request);
        if (battle.rematch) return { id: battle.rematch }; // The friend was first
        const now = clock();
        if (battle.entries.length < 2 || battle.entries.some((e) => stateOf(e, now) !== 'done')) {
          throw new ApiError(400, 'bad-request');
        }
        const id = newId();
        store.transaction(() => {
          const sea = makeSea(randomInt(1, 1e9), battle.sea.level);
          store.addBattle(id, hash(newSecret()), sea, battle.live, now); // Needs no link
          battle.entries.forEach((e, i) => store.addEntry(id, i === 0 ? 1 : 2, e.player, e.name));
          store.setRematch(battle.id, id);
        });
        live.changed(battle.id);
        return { id };
      }
    );

    app.post('/:id/start', { schema: { ...OF_ONE, response: { 200: Battle } } }, async (request) => {
      const { player, battle } = find(request);
      if (battle.live) throw new ApiError(400, 'bad-request');
      store.start(battle.id, player, clock());
      live.changed(battle.id);
      return show(battle.id, player);
    });

    app.put('/:id/route', { schema: { ...OF_ONE, body: SavedRoute } }, async (request, reply) => {
      save(request, request.body.route, false);
      return reply.code(204).send();
    });

    app.post(
      '/:id/done',
      { schema: { ...OF_ONE, body: SavedRoute, response: { 200: Battle } } },
      async (request) => show(request.params.id, save(request, request.body.route, true))
    );
  };
}
