/**
 * The rules of the game: makes a sea, measures routes, and plays as the computer.
 * The same seed gives the same sea and the same computer route in every browser, so everybody
 * gets the same daily puzzle. Any change here changes the puzzles, which sea.spec.ts will notice.
 */
export const LEVELS = ['today', 'calm', 'choppy', 'stormy'] as const;
export type Level = (typeof LEVELS)[number];

const SETTINGS: Record<Level, { spots: number; fuel: number }> = {
  today: { spots: 22, fuel: 250 },
  calm: { spots: 14, fuel: 205 },
  choppy: { spots: 22, fuel: 250 },
  stormy: { spots: 30, fuel: 285 },
};

export interface Point {
  x: number;
  y: number;
}

export interface Spot extends Point {
  people: number;
}

/** Numbers of the spots to visit, in order. The harbour, number 0, is left out of both ends. */
export type Route = readonly number[];

export interface Sea {
  seed: number;
  level: Level;
  fuel: number;
  /** The first one is the harbour. */
  spots: readonly Spot[];
  /** Distance from spot to spot. */
  distance: readonly (readonly number[])[];
}

/** What it takes to save a sea. The distances can be worked out again. */
export type SavedSea = Omit<Sea, 'distance'>;

const HARBOUR: Spot = { x: 50, y: 99, people: 0 };
const MIN_GAP = 11.5;

/** Random numbers that are the same everywhere for the same seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Not Math.hypot: browsers may round it differently
export const gap = (a: Point, b: Point) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

export function makeSea(seed: number, level: Level): Sea {
  const { spots: count, fuel } = SETTINGS[level];
  const random = randomFrom(seed);
  const spots = [HARBOUR];
  while (spots.length <= count) {
    const spot = { x: 8 + random() * 84, y: 9 + random() * 76, people: 1 + Math.floor(random() * 9) };
    if (spots.every((other) => gap(spot, other) > MIN_GAP)) spots.push(spot);
  }
  return openSea({ seed, level, fuel, spots });
}

export function openSea(saved: SavedSea): Sea {
  const { spots } = saved;
  return { ...saved, distance: spots.map((a) => spots.map((b) => gap(a, b))) };
}

/** From the harbour, past every stop and back. */
export function routeLength(sea: Sea, route: Route): number {
  let sum = 0;
  let at = 0;
  for (const spot of route) {
    sum += sea.distance[at][spot];
    at = spot;
  }
  return sum + sea.distance[at][0];
}

export const fits = (sea: Sea, route: Route) => routeLength(sea, route) <= sea.fuel;

/** Whether these are stops on this sea, each only once, and the boat gets home. */
export const isPossible = (sea: Sea, route: Route) =>
  route.every((spot) => Number.isInteger(spot) && spot > 0 && spot < sea.spots.length) &&
  new Set(route).size === route.length &&
  fits(sea, route);

export const peopleOn = (sea: Sea, route: Route) =>
  route.reduce((sum, spot) => sum + sea.spots[spot].people, 0);

export const insert = (route: Route, index: number, spot: number): Route => [
  ...route.slice(0, index),
  spot,
  ...route.slice(index),
];

/** Turns stretches of the route around for as long as that makes it shorter. */
function untangle({ distance }: Sea, route: Route): Route {
  const stops = [0, ...route, 0];
  for (let better = true; better; ) {
    better = false;
    for (let i = 1; i < stops.length - 2; i++) {
      for (let j = i + 1; j < stops.length - 1; j++) {
        const now = distance[stops[i - 1]][stops[i]] + distance[stops[j]][stops[j + 1]];
        const turned = distance[stops[i - 1]][stops[j]] + distance[stops[i]][stops[j + 1]];
        if (turned < now - 1e-9) {
          stops.splice(i, j - i + 1, ...stops.slice(i, j + 1).reverse());
          better = true;
        }
      }
    }
  }
  return stops.slice(1, -1);
}

/** Keeps adding one of the three spots that give most people for the extra distance. */
function fill(sea: Sea, start: Route, random: () => number): Route {
  const { distance, spots, fuel } = sea;
  let route = start;
  for (;;) {
    const used = routeLength(sea, route);
    const options: { spot: number; index: number; value: number }[] = [];
    for (let spot = 1; spot < spots.length; spot++) {
      if (route.includes(spot)) continue;
      let extra = Infinity;
      let index = 0;
      for (let i = 0; i <= route.length; i++) {
        const from = route[i - 1] ?? 0;
        const to = route[i] ?? 0;
        const detour = distance[from][spot] + distance[spot][to] - distance[from][to];
        if (detour < extra) {
          extra = detour;
          index = i;
        }
      }
      if (used + extra <= fuel) options.push({ spot, index, value: spots[spot].people / (extra + 0.1) });
    }
    if (options.length === 0) return route;
    options.sort((a, b) => b.value - a.value || a.spot - b.spot);
    const pick = options[Math.floor(random() * Math.min(3, options.length))];
    route = untangle(sea, insert(route, pick.index, pick.spot));
  }
}

const STARTS = 3;
const ROUNDS = 1500;

/**
 * The computer's route: drops a third of the stops at random, fills up again, and carries on from
 * the new route if it is at least as good. Not proven to be the best there is, but hard to beat.
 */
export function solve(sea: Sea): Route {
  let best: Route = [];
  for (let start = 1; start <= STARTS; start++) {
    const random = randomFrom(sea.seed * 31 + start);
    let current: Route = [];
    for (let round = 0; round < ROUNDS; round++) {
      const next = fill(sea, current.filter(() => random() > 0.35), random);
      if (peopleOn(sea, next) >= peopleOn(sea, current) || random() < 0.03) current = next;
      if (peopleOn(sea, next) > peopleOn(sea, best)) best = next;
    }
  }
  return best;
}
