import { Signal, computed, signal } from '@angular/core';
import { Route, Sea, fits, insert, peopleOn, routeLength } from '@rescue-boat/shared/sea';

/** Planning the route, watching the boat sail it, or back home with the result. */
export type Phase = 'planning' | 'sailing' | 'home';

/** Translation keys under SAY. */
export type Message =
  | 'HELP' | 'KEPT' | 'START' | 'TIP' | 'FITS' | 'NO_FUEL' | 'TOO_FAR'
  | 'DRAG' | 'DROP' | 'SAILING' | 'HOME' | 'COMPUTER';

/** Somebody else's route, drawn on top of the player's. */
export interface Rival {
  who: 'computer' | 'friend';
  route: Route;
}

/** Planning a route on a sea. Shared by solo games and battles, and used by the sea board. */
export abstract class Planner {
  private readonly earlier = signal<readonly Route[]>([]);

  readonly sea;
  readonly route = signal<Route>([]);
  readonly phase = signal<Phase>('planning');
  readonly message = signal<Message>('HELP');
  /** Stops the boat has reached on this trip. */
  readonly reached = signal(0);
  /** Whether the route can't be changed now. */
  abstract readonly locked: Signal<boolean>;
  abstract readonly rival: Signal<Rival | null>;

  readonly canUndo = computed(() => this.earlier().length > 0);
  readonly people = computed(() => {
    const route = this.route();
    return peopleOn(this.sea(), this.phase() === 'sailing' ? route.slice(0, this.reached()) : route);
  });
  /** In the same unit as the sea: 10 to a nautical mile. */
  readonly fuel = computed(() => {
    const { fuel, distance } = this.sea();
    const route = this.route();
    const home = distance[route.at(-1) ?? 0][0];
    const used = routeLength(this.sea(), route);
    return { out: (used - home) / fuel, home: home / fuel, left: fuel - used };
  });

  constructor(sea: Sea) {
    this.sea = signal(sea);
  }

  /** The player has another route now. */
  protected abstract changed(route: Route): void;

  /** The boat is back in harbour. */
  arrive(): void {}

  /** Adds a spot as the last stop, or takes it off the route. */
  toggle(spot: number): void {
    if (this.locked()) return;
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
    if (!previous || this.locked()) return;
    this.earlier.update((all) => all.slice(0, -1));
    this.setRoute(previous);
  }

  /** Another sea, or the same one from the start. */
  protected reset(sea: Sea, route: Route): void {
    this.sea.set(sea);
    this.route.set(route);
    this.earlier.set([]);
  }

  private change(route: Route): void {
    if (this.locked()) return;
    this.earlier.update((all) => [...all, this.route()]);
    this.setRoute(route);
  }

  private setRoute(route: Route): void {
    this.route.set(route);
    this.changed(route);
    this.message.set(route.length > 0 ? 'TIP' : 'START');
  }
}
