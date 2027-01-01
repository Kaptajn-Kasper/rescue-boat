import type { Battle, BattleLevel, Result } from '@rescue-boat/shared';
import { openSea, peopleOn } from '@rescue-boat/shared/sea';
import type { BattleRecord, EntryRecord } from './db/store.ts';

export const TIME_LIMIT = 3 * 60_000;
/** A route that arrives this late still counts, to allow for slow connections. */
export const GRACE = 3000;
/** From both are ready until a live race starts. */
export const COUNTDOWN = 5000;

/** Who has the page open, and who has pressed Ready. */
export interface Presence {
  here: ReadonlySet<string>;
  ready: ReadonlySet<string>;
}

/** Worked out from the saved times, so that nothing is lost if the server restarts. */
export function stateOf({ startedAt, doneAt }: EntryRecord, now: number): Battle['you']['state'] {
  if (startedAt === null) return 'waiting';
  if (now < startedAt) return 'starting';
  return doneAt !== null || now > startedAt + TIME_LIMIT + GRACE ? 'done' : 'playing';
}

/** When the state changes next, if nobody does anything. */
export function nextChange({ entries }: BattleRecord, now: number): number | undefined {
  const times = entries.flatMap(({ startedAt, doneAt }) =>
    startedAt === null || doneAt !== null ? [] : [startedAt, startedAt + TIME_LIMIT + GRACE + 1]
  );
  const coming = times.filter((time) => time > now);
  return coming.length > 0 ? Math.min(...coming) : undefined;
}

/**
 * All that a player may see. The sea is left out until they have started, and the other's
 * result until both are done. In a live race they see how many people the other has.
 */
export function viewOf(battle: BattleRecord, player: string, now: number, { here, ready }: Presence): Battle {
  const you = battle.entries.find((entry) => entry.player === player)!;
  const other = battle.entries.find((entry) => entry.player !== player);
  const state = stateOf(you, now);
  const started = state === 'playing' || state === 'done';
  const otherDone = !!other && stateOf(other, now) === 'done';
  const sea = openSea(battle.sea);

  const resultOf = ({ route, startedAt, doneAt }: EntryRecord): Result => {
    const used = Math.min(TIME_LIMIT, (doneAt ?? Infinity) - startedAt!);
    // Whole seconds, so that the times people see also decide who wins
    return { route: [...route], people: peopleOn(sea, route), time: Math.ceil(used / 1000) };
  };
  const yours = state === 'done' ? resultOf(you) : undefined;
  const theirs = yours && otherDone ? resultOf(other) : undefined;

  return {
    id: battle.id,
    level: battle.sea.level as BattleLevel,
    live: battle.live,
    now,
    you: {
      name: you.name,
      state,
      ready: ready.has(player),
      ...(state === 'starting' && { startsAt: you.startedAt! }),
      ...(state === 'playing' && { endsAt: you.startedAt! + TIME_LIMIT, route: [...you.route] }),
      ...(yours && { result: yours }),
    },
    ...(other && {
      other: {
        name: other.name,
        done: otherDone,
        here: here.has(other.player),
        ready: ready.has(other.player),
        ...(battle.live && started && { people: peopleOn(sea, other.route) }),
        ...(theirs && { result: theirs }),
      },
    }),
    ...(yours && theirs && { winner: winnerOf(yours, theirs) }),
    ...(battle.rematch && { rematch: battle.rematch }),
    ...(started && { sea: battle.sea as Battle['sea'] }),
  };
}

/** Most people wins, and then the least time. */
function winnerOf(you: Result, other: Result): NonNullable<Battle['winner']> {
  const ahead = you.people - other.people || other.time - you.time;
  return ahead === 0 ? 'nobody' : ahead > 0 ? 'you' : 'other';
}
