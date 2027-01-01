/** The API, described once: the server validates with these schemas, and the app uses their types. */
import { Type, type Static } from 'typebox';

export const Health = Type.Object({ status: Type.Literal('ok') });

/** Every answer that isn't a success. */
export const ERROR_CODES = [
  'bad-request',
  'battle-full',
  'internal',
  'not-allowed',
  'not-connected',
  'not-found',
  'time-up',
  'too-many-requests',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface ApiErrorBody {
  error: ErrorCode;
}

const Name = Type.String({ minLength: 1, maxLength: 20, pattern: '\\S' });
/** From the link. The length only keeps nonsense out. */
const Secret = Type.String({ minLength: 1, maxLength: 100 });
/** Today's sea is left out, as people can have practised on it. */
export const BattleLevel = Type.Union([Type.Literal('calm'), Type.Literal('choppy'), Type.Literal('stormy')]);
export type BattleLevel = Static<typeof BattleLevel>;
const Route = Type.Array(Type.Integer(), { maxItems: 100 });

export const NewBattle = Type.Object({
  name: Name,
  level: BattleLevel,
  /** Whether both start at the same time. */
  live: Type.Optional(Type.Boolean()),
});
export type NewBattle = Static<typeof NewBattle>;
export const MadeBattle = Type.Object({ id: Type.String(), secret: Type.String() });
export type MadeBattle = Static<typeof MadeBattle>;

export const LinkSecret = Type.Object({ secret: Secret });
export const Invitation = Type.Object({ from: Type.String(), level: BattleLevel, live: Type.Boolean() });
export type Invitation = Static<typeof Invitation>;
export const Join = Type.Object({ secret: Secret, name: Name });
export const Ready = Type.Object({ ready: Type.Boolean() });
export const Rematch = Type.Object({ id: Type.String() });
export type Rematch = Static<typeof Rematch>;
export const SavedRoute = Type.Object({ route: Route });

export const Result = Type.Object({
  route: Route,
  people: Type.Integer(),
  /** Seconds used. */
  time: Type.Integer(),
});
export type Result = Static<typeof Result>;

const Summary = {
  id: Type.String(),
  level: BattleLevel,
  live: Type.Boolean(),
  you: Type.Object({
    name: Type.String(),
    state: Type.Union([
      /** Hasn't started. */
      Type.Literal('waiting'),
      /** A live race is counting down. */
      Type.Literal('starting'),
      Type.Literal('playing'),
      Type.Literal('done'),
    ]),
    /** Has pressed Ready for a live race. */
    ready: Type.Boolean(),
    /** While starting. */
    startsAt: Type.Optional(Type.Integer()),
    /** While playing. */
    endsAt: Type.Optional(Type.Integer()),
    route: Type.Optional(Route),
    /** When done. */
    result: Type.Optional(Result),
  }),
  /** Missing until somebody has joined. The result waits until both are done. */
  other: Type.Optional(
    Type.Object({
      name: Type.String(),
      done: Type.Boolean(),
      /** Has the page open. */
      here: Type.Boolean(),
      ready: Type.Boolean(),
      /** People on their route, in a live race that has started. */
      people: Type.Optional(Type.Integer()),
      result: Type.Optional(Result),
    })
  ),
  /** When both are done. */
  winner: Type.Optional(Type.Union([Type.Literal('you'), Type.Literal('other'), Type.Literal('nobody')])),
  /** The next battle between the same two, if one of them has asked for it. */
  rematch: Type.Optional(Type.String()),
};

/** A battle as one of its players may see it. */
export const Battle = Type.Object({
  ...Summary,
  /** The server's time, as the browser's clock can be wrong. */
  now: Type.Integer(),
  /** Missing until you have started, so that nobody can plan before their time runs. */
  sea: Type.Optional(
    Type.Object({
      seed: Type.Integer(),
      level: BattleLevel,
      fuel: Type.Number(),
      spots: Type.Array(Type.Object({ x: Type.Number(), y: Type.Number(), people: Type.Integer() })),
    })
  ),
});
export type Battle = Static<typeof Battle>;

export const Battles = Type.Array(Type.Object(Summary));
export type Battles = Static<typeof Battles>;
