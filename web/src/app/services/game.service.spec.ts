import { TestBed } from '@angular/core/testing';
import { fits, makeSea, solve } from '@rescue-boat/shared/sea';
import { dayNumber } from './daily.service';
import { GameService } from './game.service';

const DAILY_KEY = 'rescue-boat-daily';
const start = () => {
  TestBed.resetTestingModule();
  return TestBed.inject(GameService);
};
const sail = (game: GameService) => {
  game.setSail();
  game.arrive();
};
const follow = (game: GameService, route: readonly number[]) => route.forEach((spot) => game.toggle(spot));

describe('GameService', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ now: new Date(2027, 0, 5, 12) });
  });
  afterEach(() => vi.useRealTimers());

  it('adds stops at the end, takes them off again and undoes it', () => {
    const game = start();
    follow(game, [11, 18, 11]);
    expect(game.route()).toEqual([18]);
    game.undo();
    expect(game.route()).toEqual([11, 18]);
    game.clear();
    expect(game.route()).toEqual([]);
    expect(game.message()).toBe('START');
  });

  it('never lets the boat run out of fuel', () => {
    const game = start();
    for (let spot = 1; spot < game.sea().spots.length; spot++) game.toggle(spot);
    expect(fits(game.sea(), game.route())).toBe(true);
    expect(['FITS', 'NO_FUEL']).toContain(game.message());
    const before = game.route();
    const spot = game.sea().spots.findIndex((_, s) => s > 0 && !before.includes(s) && !game.canInsert(0, s));
    game.insertAt(0, spot);
    expect(game.route()).toBe(before);
    expect(game.message()).toBe('TOO_FAR');
  });

  it('fits a stop in between two others', () => {
    const game = start();
    follow(game, [11, 12]);
    game.insertAt(1, 6);
    expect(game.route()).toEqual([11, 6, 12]);
  });

  it('can be matched by following the computer', () => {
    const game = start();
    follow(game, solve(game.sea()));
    sail(game);
    expect(game.phase()).toBe('home');
    expect(game.people()).toBe(game.computerPeople());
  });

  it('remembers the best daily result and the route', () => {
    let game = start();
    follow(game, [11, 18]);
    sail(game);
    const best = game.people();
    game.toggle(18);
    sail(game);
    game = start();
    expect(game.route()).toEqual([11]);
    expect(game.today()?.best).toBe(best);
  });

  it('stops counting once the computer\'s route has been seen', () => {
    const game = start();
    follow(game, [11]);
    sail(game);
    game.toggleComputer();
    follow(game, [18]);
    sail(game);
    expect(game.people()).toBeGreaterThan(game.today()!.best);
  });

  it('saves nothing from the practice levels', () => {
    const game = start();
    game.open('calm');
    game.toggle(1);
    sail(game);
    game.toggleComputer();
    expect(game.today()).toBeUndefined();
    expect(localStorage.getItem(DAILY_KEY)).toBeNull();
  });

  it('counts days in a row, across months and before today is played', () => {
    const played = { best: 9, route: [], seenComputer: false };
    const days = { 20261230: played, 20270101: played, 20270102: played, 20270103: played, 20270104: played };
    localStorage.setItem(DAILY_KEY, JSON.stringify(days));
    const game = start();
    expect(game.streak()).toBe(4);
    game.toggle(11);
    sail(game);
    expect(game.streak()).toBe(5);
  });

  it('moves on to the new day when the app is left open', () => {
    const game = start();
    game.toggle(11);
    vi.setSystemTime(new Date(2027, 0, 6, 8));
    game.checkDay();
    expect(game.sea().seed).toBe(dayNumber(new Date()));
    expect(game.route()).toEqual([]);
  });

  it.each(['{', '[]', '7', '{"20270105":null}', '{"20270105":{"best":5,"route":[99]}}', '{"20270105":{"best":5,"route":[1,1]}}'])(
    'starts empty with damaged data: %s',
    (saved) => {
      localStorage.setItem(DAILY_KEY, saved);
      const game = start();
      expect(game.route()).toEqual([]);
      expect(game.sea()).toEqual(makeSea(20270105, 'today'));
    }
  );
});
