import { Injectable, computed, inject, signal } from '@angular/core';
import type { Battle, Battles, Invitation, MadeBattle, NewBattle, Rematch } from '@rescue-boat/shared';
import { Route, makeSea, openSea, peopleOn, solve } from '@rescue-boat/shared/sea';
import { ApiService, Problem, problemOf } from './api.service';
import { Planner, Rival } from './planner';
import { StorageService } from './storage.service';

const NAME_KEY = 'rescue-boat-name';
/** Secrets of the links people have made, so that they can send them again. */
const LINKS_KEY = 'rescue-boat-links';
const RETRY_MS = 1000;

/** One battle against a friend: the player's own part of it, and what the server tells. */
@Injectable()
export class BattleService extends Planner {
  private readonly api = inject(ApiService);
  private readonly storage = inject(StorageService);
  private id = '';
  private secret = '';
  /** How far the server's clock is ahead of this one. */
  private ahead = 0;
  private readonly time = signal(Date.now());
  private events: EventSource | null = null;
  private reconnecting: ReturnType<typeof setTimeout> | undefined;
  private loading = false;
  private unsaved = false;
  private saving = false;
  private finishing = false;

  readonly battle = signal<Battle | null>(null);
  readonly invitation = signal<Invitation | null>(null);
  readonly battles = signal<Battles>([]);
  readonly problem = signal<Problem | null>(null);
  /** Waiting for the server to do what the player asked for. */
  readonly busy = signal(false);
  readonly name = signal(this.storage.read(NAME_KEY) ?? '');
  readonly showRoute = signal<Rival['who'] | null>(null);

  readonly state = computed(() => this.battle()?.you.state);
  /** Seconds left to plan, or until a live race starts. */
  readonly left = computed(() => {
    const you = this.battle()?.you;
    const end = you?.startsAt ?? you?.endsAt ?? 0;
    return Math.max(0, Math.ceil((end - this.ahead - this.time()) / 1000));
  });
  override readonly locked = computed(() => this.state() !== 'playing' || this.left() === 0);
  readonly computerRoute = computed<Route>(() => (this.battle()?.winner ? solve(this.sea()) : []));
  readonly computerPeople = computed(() => peopleOn(this.sea(), this.computerRoute()));
  override readonly rival = computed<Rival | null>(() => {
    const who = this.showRoute();
    if (!who) return null;
    return { who, route: who === 'computer' ? this.computerRoute() : (this.battle()?.other?.result?.route ?? []) };
  });

  constructor() {
    super(makeSea(1, 'calm')); // Until the server sends the real one
  }

  /** The address to send to a friend, if this browser knows it. */
  link(): string | null {
    const secret = this.secret || this.links()[this.id];
    return secret ? `${location.origin}/battle/${this.id}#${secret}` : null;
  }

  /** Shows the battle with this id and the secret from the link, if there is one. */
  async open(id: string, secret: string): Promise<void> {
    this.id = id;
    this.secret = secret;
    await this.load();
    if (this.battle()) this.connect();
    if (this.problem() !== 'not-found' || !secret) return;
    // Not one of the players, or not yet
    await this.attempt(async () =>
      this.invitation.set(await this.api.send<Invitation>('POST', `/battles/${id}/look`, { secret }))
    );
  }

  async list(): Promise<void> {
    await this.attempt(async () => this.battles.set(await this.api.send<Battles>('GET', '/battles')));
  }

  /** The address of the new battle, or nothing if it didn't work. */
  async make(name: string, level: NewBattle['level'], live: boolean): Promise<string | undefined> {
    let address: string | undefined;
    await this.attempt(async () => {
      const made = await this.api.send<MadeBattle>('POST', '/battles', { name, level, live });
      this.remember(name);
      const latest = Object.entries(this.links()).slice(-19);
      this.storage.write(LINKS_KEY, JSON.stringify(Object.fromEntries([...latest, [made.id, made.secret]])));
      address = `/battle/${made.id}`;
    });
    return address;
  }

  async join(name: string): Promise<void> {
    await this.attempt(async () => {
      await this.ask('POST', '/join', { secret: this.secret, name });
      this.remember(name);
      this.invitation.set(null);
      this.connect();
    });
  }

  async start(): Promise<void> {
    await this.attempt(() => this.ask('POST', '/start'));
  }

  /** For a live race. It starts when both are ready. */
  async ready(ready: boolean): Promise<void> {
    await this.attempt(() => this.ask('POST', '/ready', { ready }));
  }

  /** The address of the next battle between the same two, or nothing if it didn't work. */
  async rematch(): Promise<string | undefined> {
    let address: string | undefined;
    await this.attempt(async () => {
      address = `/battle/${(await this.api.send<Rematch>('POST', `/battles/${this.id}/rematch`)).id}`;
    });
    return address;
  }

  /** Gets every change as it happens, and first the latest. */
  connect(): void {
    this.disconnect();
    const events = new EventSource(`/api/battles/${this.id}/events`);
    this.events = events;
    events.onmessage = ({ data }: MessageEvent<string>) => this.show(JSON.parse(data) as Battle);
    events.onerror = () => {
      // The browser tries again by itself, except after an error such as the 502 during a release
      if (events.readyState !== EventSource.CLOSED) return;
      this.reconnecting = setTimeout(() => this.connect(), 2 * RETRY_MS);
    };
  }

  /** Also tells the friend that the player isn't here. */
  disconnect(): void {
    clearTimeout(this.reconnecting);
    this.events?.close();
    this.events = null;
  }

  /** Hands in the route. Keeps trying, as it is the last chance. */
  async finish(): Promise<void> {
    if (this.finishing || this.state() !== 'playing') return;
    this.finishing = true;
    this.busy.set(true);
    while (this.state() === 'playing') {
      try {
        await this.ask('POST', '/done', { route: this.route() });
        this.problem.set(null);
      } catch (e) {
        this.problem.set(problemOf(e));
        // Perhaps the time was up. Then the server has the result
        if (problemOf(e) !== 'offline') await this.load();
        if (this.state() === 'playing') await wait(RETRY_MS);
      }
    }
    this.busy.set(false);
    this.finishing = false;
  }

  /** Gets the latest from the server. */
  async load(): Promise<void> {
    this.loading = true;
    try {
      await this.ask('GET', '');
      this.problem.set(null);
    } catch (e) {
      this.problem.set(problemOf(e));
    }
    this.loading = false;
  }

  /** To be called often while a clock runs. Finishes when time is up. */
  tick(): void {
    this.time.set(Date.now());
    if (this.left() > 0) return;
    if (this.state() === 'playing') void this.finish();
    // Normally the server has told already
    if (this.state() === 'starting' && !this.loading) void this.load();
  }

  toggleRoute(who: Rival['who']): void {
    this.showRoute.update((shown) => (shown === who ? null : who));
  }

  protected override changed(): void {
    this.unsaved = true;
    void this.save();
  }

  /** One request at a time, so that they arrive in order. Always sends the latest route. */
  private async save(): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    while (this.unsaved && this.state() === 'playing' && !this.finishing) {
      this.unsaved = false;
      try {
        await this.api.send('PUT', `/battles/${this.id}/route`, { route: this.route() });
        this.problem.set(null);
      } catch (e) {
        if (problemOf(e) === 'time-up') {
          await this.load();
        } else {
          this.problem.set(problemOf(e));
          this.unsaved = true;
          await wait(RETRY_MS);
        }
      }
    }
    this.saving = false;
  }

  private async ask(method: 'GET' | 'POST', path: string, body?: object): Promise<void> {
    this.show(await this.api.send<Battle>(method, `/battles/${this.id}${path}`, body));
  }

  private show(battle: Battle): void {
    // Answers and events can overtake each other
    if (battle.now < (this.battle()?.now ?? 0)) return;
    const { you, sea } = battle;
    this.ahead = battle.now - Date.now();
    this.time.set(Date.now());
    // While playing, this browser has the latest route
    if (sea && (you.state !== 'playing' || this.state() !== 'playing')) {
      this.reset(openSea(sea), you.result?.route ?? you.route ?? []);
      this.message.set(this.route().length > 0 ? 'KEPT' : 'HELP');
    }
    this.phase.set(you.state === 'done' ? 'home' : 'planning');
    this.battle.set(battle);
  }

  private async attempt(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await work();
    } catch (e) {
      this.problem.set(problemOf(e));
    } finally {
      this.busy.set(false);
    }
  }

  private remember(name: string): void {
    this.name.set(name);
    this.storage.write(NAME_KEY, name);
  }

  private links(): Record<string, string> {
    try {
      return (JSON.parse(this.storage.read(LINKS_KEY) ?? '{}') ?? {}) as Record<string, string>;
    } catch {
      return {}; // Not ours, or damaged
    }
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
