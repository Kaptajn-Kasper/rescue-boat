import { Injectable, computed, inject, signal } from '@angular/core';
import { Level, Route, isPossible, makeSea, peopleOn, solve } from '@rescue-boat/shared/sea';
import { DailyService, dayNumber } from './daily.service';
import { Message, Planner, Rival } from './planner';

/** One solo game: the sea, the player's route and how it went. */
@Injectable({ providedIn: 'root' })
export class GameService extends Planner {
  private readonly daily = inject(DailyService);

  /** Worked out after the first trip on a sea. */
  readonly computerRoute = signal<Route | null>(null);
  readonly showComputer = signal(false);

  override readonly locked = computed(() => this.phase() === 'sailing');
  override readonly rival = computed<Rival | null>(() =>
    this.showComputer() ? { who: 'computer', route: this.computerRoute() ?? [] } : null
  );
  readonly level = computed(() => this.sea().level);
  readonly computerPeople = computed(() => peopleOn(this.sea(), this.computerRoute() ?? []));
  /** The saved result of today's sea, or nothing on the other levels. */
  readonly today = computed(() =>
    this.level() === 'today' ? this.daily.result(this.sea().seed) : undefined
  );
  readonly streak = computed(() => this.daily.streak());

  constructor() {
    super(makeSea(dayNumber(new Date()), 'today'));
    this.open('today');
  }

  open(level: Level): void {
    const seed = level === 'today' ? dayNumber(new Date()) : 1 + Math.floor(Math.random() * 1e9);
    const sea = makeSea(seed, level);
    const saved = level === 'today' ? this.daily.result(seed).route : [];
    this.reset(sea, isPossible(sea, saved) ? saved : []);
    this.computerRoute.set(null);
    this.plan(this.route().length > 0 ? 'KEPT' : 'HELP');
  }

  /** Moves on to the new day's sea if the app has been open since yesterday. */
  checkDay(): void {
    const old = this.level() === 'today' && this.sea().seed !== dayNumber(new Date());
    if (old && this.phase() !== 'sailing') this.open('today');
  }

  setSail(): void {
    if (this.route().length === 0) return;
    this.reached.set(0);
    this.showComputer.set(false);
    this.phase.set('sailing');
    this.message.set('SAILING');
  }

  override arrive(): void {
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

  protected override changed(route: Route): void {
    if (this.today()) this.daily.update(this.sea().seed, { route });
    this.phase.set('planning');
    this.showComputer.set(false);
  }

  private plan(message: Message): void {
    this.phase.set('planning');
    this.showComputer.set(false);
    this.message.set(message);
  }
}
