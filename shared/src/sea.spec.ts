import { describe, expect, it } from 'vitest';
import { LEVELS, type Route, type Sea, fits, insert, isPossible, makeSea, openSea, peopleOn, routeLength, solve } from './sea.ts';

/** A beginner's plan: always sail to the nearest spot that can still be reached. */
function nearestFirst(sea: Sea): Route {
  const route: number[] = [];
  for (;;) {
    const at = route.at(-1) ?? 0;
    const open = sea.spots
      .map((_, spot) => spot)
      .filter((spot) => spot > 0 && !route.includes(spot) && fits(sea, [...route, spot]))
      .sort((a, b) => sea.distance[at][a] - sea.distance[at][b]);
    if (open.length === 0) return route;
    route.push(open[0]);
  }
}

describe('sea', () => {
  // Fails if a change gives people a different daily puzzle, or a different score to beat.
  it('is the same for everyone on the same day', () => {
    const sea = makeSea(20270105, 'today');
    expect(sea.spots.slice(1).map((s) => s.people).join('')).toBe('9144923213928437855787');
    expect(sea.spots[1].x).toBeCloseTo(14.669138, 6);
    expect(solve(sea)).toEqual([11, 18, 17, 16, 19, 13, 10, 22, 20, 1, 12, 21]);
  });

  it('can be saved and opened again', () => {
    const sea = makeSea(7, 'stormy');
    const { distance: _, ...saved } = sea;
    expect(openSea(JSON.parse(JSON.stringify(saved)))).toEqual(sea);
  });

  it('knows an impossible route', () => {
    const sea = makeSea(1, 'calm');
    expect(isPossible(sea, [])).toBe(true);
    expect(isPossible(sea, [3, 4])).toBe(true);
    const everyone = sea.spots.map((_, spot) => spot).slice(1);
    for (const route of [[0], [-1], [15], [1.5], [3, 3], everyone]) expect(isPossible(sea, route)).toBe(false);
  });

  it('measures a route from the harbour and back', () => {
    const sea = makeSea(1, 'calm');
    expect(routeLength(sea, [])).toBe(0);
    expect(routeLength(sea, [3])).toBeCloseTo(2 * sea.distance[0][3]);
    expect(peopleOn(sea, [3, 4])).toBe(sea.spots[3].people + sea.spots[4].people);
  });

  it('inserts a stop anywhere', () => {
    expect(insert([1, 2], 0, 9)).toEqual([9, 1, 2]);
    expect(insert([1, 2], 2, 9)).toEqual([1, 2, 9]);
  });

  it.each(LEVELS)('has a computer that follows the rules and plays well: %s', (level) => {
    for (let seed = 1; seed <= 5; seed++) {
      const sea = makeSea(seed, level);
      const route = solve(sea);
      expect(fits(sea, route)).toBe(true);
      expect(new Set(route).size).toBe(route.length);
      expect(route).not.toContain(0);
      expect(peopleOn(sea, route)).toBeGreaterThanOrEqual(peopleOn(sea, nearestFirst(sea)));
      // There is always something left to choose between
      expect(route.length).toBeLessThan(sea.spots.length - 1);
    }
  });
});
