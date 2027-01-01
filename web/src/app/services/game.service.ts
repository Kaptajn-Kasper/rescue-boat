import { Injectable, computed, inject, signal } from '@angular/core';
import { Level, Route, Sea, fits, insert, makeSea, peopleOn, routeLength, solve } from '@rescue-boat/shared/sea';
import { DailyService, dayNumber } from './daily.service';

/** Planning the route, watching the boat sail it, or back home with the result. */
export type Phase = 'planning' | 'sailing' | 'home';

/** Translation keys under SAY. */
export type Message =
  | 'HELP' | 'KEPT' | 'START' | 'TIP' | 'FITS' | 'NO_FUEL' | 'TOO_FAR'
  | 'DRAG' | 'DROP' | 'SAILING' | 'HOME' | 'COMPUTER';

/** One game: the sea, the player's route and how it went. */
@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly daily = inject(DailyService);
  private readonly earlier = signal<readonly Route[]>([]);

  readonly sea = signal<Sea>(makeSea(dayNumber(new Date()), 'today'));
  readonly route = signal<Route>([]);
  readonly phase = signal<Phase>('planning');
  readonly message = signal<Message>('HELP');
  /** Stops the boat has reached on this trip. */
  readonly reached = signal(0);
  /** Worked out after the first trip on a sea. */
  readonly computerRoute = signal<Route | null>(null);
  readonly showComputer = signal(false);

  readonly level = computed(() => this.sea().level);
  readonly canUndo = computed(() => this.earlier().length > 0);
  readonly people = computed(() => {
    const route = this.route();
    return peopleOn(this.sea(), this.phase() === 'sailing' ? route.slice(0, this.reached()) : route);
  });
  readonly computerPeople = computed(() => peopleOn(this.sea(), this.computerRoute() ?? []));
  /** In the same unit as the sea: 10 to a nautical mile. */
  readonly fuel = computed(() => {
    const { fuel, distance } = this.sea();
    const route = this.route();
    const home = distance[route.at(-1) ?? 0][0];
    const used = routeLength(this.sea(), route);
    return { out: (used - home) / fuel, home: home / fuel, left: fuel - used };
  });
  /** The saved result of today's sea, or nothing on the other levels. */
  readonly today = computed(() =>
    this.level() === 'today' ? this.daily.result(this.sea().seed) : undefined
  );
  readonly streak = computed(() => this.daily.streak());

  constructor() {
    this.open('today');
  }

  open(level: Level): void {
    const seed = level === 'today' ? dayNumber(new Date()) : 1 + Math.floor(Math.random() * 1e9);
    const sea = makeSea(seed, level);
    const saved = level === 'today' ? this.daily.result(seed).route : [];
    const usable =
      saved.every((spot) => spot > 0 && spot < sea.spots.length) &&
      new Set(saved).size === saved.length &&
      fits(sea, saved);
    this.sea.set(sea);
    this.route.set(usable ? saved : []);
    this.earlier.set([]);
    this.computerRoute.set(null);
    this.plan(this.route().length > 0 ? 'KEPT' : 'HELP');
  }

  /** Moves on to the new day's sea if the app has been open since yesterday. */
  checkDay(): void {
    const old = this.level() === 'today' && this.sea().seed !== dayNumber(new Date());
    if (old && this.phase() !== 'sailing') this.open('today');
  }

  /** Adds a spot as the last stop, or takes it off the route. */
  toggle(spot: number): void {
    if (this.phase() === 'sailing') return;
    const route = this.route();
    if (route.includes(spot)) {
      this.change(route.filter((s) => s !== spot));
    } else if (fits(this.sea(), [...route, spot])) {
      this.change([...route, spot]);
    } else {
      const earlier = route.some((_, index) => this.canInsert(index, spot));
      this.message.set(earlier ? 'FITS' : 'NO_FUEL');
    }
  }

  canInsert(index: number, spot: number): boolean {
    return fits(this.sea(), insert(this.route(), index, spot));
  }

  insertAt(index: number, spot: number): void {
    if (this.canInsert(index, spot)) this.change(insert(this.route(), index, spot));
    else this.message.set('TOO_FAR');
  }

  clear(): void {
    this.change([]);
  }

  undo(): void {
    const previous = this.earlier().at(-1);
    if (!previous) return;
    this.earlier.update((all) => all.slice(0, -1));
    this.setRoute(previous);
  }

  setSail(): void {
    if (this.route().length === 0) return;
    this.reached.set(0);
    this.showComputer.set(false);
    this.phase.set('sailing');
    this.message.set('SAILING');
  }

  /** The boat is back in harbour. */
  arrive(): void {
    if (this.phase() !== 'sailing') return;
    this.phase.set('home');
    this.message.set('HOME');
    if (!this.computerRoute()) this.computerRoute.set(solve(this.sea()));
    const today = this.today();
    if (today && !today.seenComputer) {
      this.daily.update(this.sea().seed, { best: Math.max(today.best, this.people()) });
    }
  }

  improve(): void {
    this.plan('TIP');
  }

  toggleComputer(): void {
    this.showComputer.update((shown) => !shown);
    this.message.set(this.showComputer() ? 'COMPUTER' : 'HOME');
    if (this.today()) this.daily.update(this.sea().seed, { seenComputer: true });
  }

  private change(route: Route): void {
    this.earlier.update((all) => [...all, this.route()]);
    this.setRoute(route);
  }

  private setRoute(route: Route): void {
    this.route.set(route);
    if (this.today()) this.daily.update(this.sea().seed, { route });
    this.plan(route.length > 0 ? 'TIP' : 'START');
  }

  private plan(message: Message): void {
    this.phase.set('planning');
    this.showComputer.set(false);
    this.message.set(message);
  }
}
