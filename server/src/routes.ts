import { randomInt } from 'node:crypto';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  Battle, Battles, Invitation, Join, LinkSecret, MadeBattle, NewBattle, SavedRoute,
} from '@rescue-boat/shared';
import { isPossible, makeSea, openSea, type Route } from '@rescue-boat/shared/sea';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import { TIME_LIMIT, stateOf, viewOf } from './battles.ts';
import type { Store } from './db/store.ts';
import { ApiError } from './errors.ts';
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
  const show = (id: string, player: string) => viewOf(store.battle(id)!, player, clock());

  const save = (request: FastifyRequest<{ Params: { id: string } }>, route: Route, done: boolean) => {
    const { player, battle, entry } = find(request);
    const now = clock();
    const state = stateOf(entry, now);
    if (state === 'ready') throw new ApiError(400, 'bad-request');
    if (state === 'done') throw new ApiError(409, 'time-up');
    if (!isPossible(openSea(battle.sea), route)) throw new ApiError(400, 'bad-request');
    store.saveRoute(battle.id, player, route, done ? Math.min(now, entry.startedAt! + TIME_LIMIT) : null);
    return player;
  };

  return async (app) => {
    const limit = (max: number, timeWindow: string) => ({ rateLimit: { max, timeWindow } });

    app.get('/', { schema: { response: { 200: Battles } } }, async (request) => {
      const player = playerOf(request);
      const now = clock();
      return player ? store.battlesOf(player).map((battle) => viewOf(battle, player, now)) : [];
    });

    app.post(
      '/',
      { config: limit(30, '10 minutes'), schema: { body: NewBattle, response: { 201: MadeBattle } } },
      async (request, reply) => {
        const { name, level } = request.body;
        const id = newId();
        const secret = newSecret();
        store.transaction(() => {
          store.addBattle(id, hash(secret), makeSea(randomInt(1, 1e9), level), clock());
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
        const { sea, entries } = findByLink(params.id, body.secret);
        if (entries.length > 1) throw new ApiError(409, 'battle-full');
        return { from: entries[0]!.name, level: sea.level as Invitation['level'] };
      }
    );

    app.post(
      '/:id/join',
      { config: limit(30, '1 minute'), schema: { ...OF_ONE, body: Join, response: { 200: Battle } } },
      async (request, reply) => {
        const { params: { id }, body } = request;
        return store.transaction(() => {
          const { entries } = findByLink(id, body.secret);
          const known = playerOf(request);
          // Pressed twice, or their own battle
          if (known && entries.some((entry) => entry.player === known)) return show(id, known);
          if (entries.length > 1) throw new ApiError(409, 'battle-full');
          const player = welcome(request, reply);
          store.addEntry(id, 2, player, body.name.trim());
          return show(id, player);
        });
      }
    );

    app.get('/:id', { schema: { ...OF_ONE, response: { 200: Battle } } }, async (request) => {
      const { player, battle } = find(request);
      return viewOf(battle, player, clock());
    });

    app.post('/:id/start', { schema: { ...OF_ONE, response: { 200: Battle } } }, async (request) => {
      const { player, battle } = find(request);
      store.start(battle.id, player, clock());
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
