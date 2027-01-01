import { Component, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import type { BattleLevel, Battles } from '@rescue-boat/shared';
import { SeaBoard } from '../board/sea-board';
import { PageTop } from '../components/page-top';
import { BattleService } from '../services/battle.service';
import { LanguageService } from '../services/language.service';
import { Planner } from '../services/planner';

const LEVELS: readonly BattleLevel[] = ['calm', 'choppy', 'stormy'];
/** How often to look for news while waiting for the friend. */
const LOOK_MS = 10_000;

/** Everything about battles: making one, accepting one, playing it and the result. */
@Component({
  selector: 'app-battle',
  imports: [PageTop, SeaBoard, TranslateModule],
  templateUrl: './battle.html',
  styleUrl: './screen.scss',
  providers: [BattleService, { provide: Planner, useExisting: BattleService }],
  host: { '(document:visibilitychange)': 'look()' },
})
export class BattleScreen implements OnInit {
  readonly id = input.required<string>();
  readonly game = inject(BattleService);
  private readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);

  readonly levels = LEVELS;
  readonly level = signal<BattleLevel>('choppy');
  readonly copied = signal(false);
  readonly canShare = typeof navigator.share === 'function';

  readonly bars = computed(() => {
    const battle = this.game.battle();
    if (!battle?.winner) return [];
    const bars = [
      { who: 'you', people: battle.you.result!.people },
      { who: 'friend', people: battle.other!.result!.people },
      { who: 'computer', people: this.game.computerPeople() },
    ];
    const most = Math.max(1, ...bars.map((bar) => bar.people));
    return bars.map((bar) => ({ ...bar, share: bar.people / most }));
  });

  constructor() {
    effect((onCleanup) => {
      if (this.game.state() !== 'playing') return;
      const timer = setInterval(() => this.game.tick(), 250);
      onCleanup(() => clearInterval(timer));
    });
    effect((onCleanup) => {
      const battle = this.game.battle();
      if (!battle || battle.winner || battle.you.state === 'playing') return;
      const timer = setInterval(() => this.look(), LOOK_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  ngOnInit(): void {
    if (this.id()) void this.game.open(this.id(), location.hash.slice(1));
    else void this.game.list();
  }

  /** Gets news from the server, unless nobody is looking. */
  look(): void {
    if (document.hidden) return;
    if (!this.id()) void this.game.list();
    else if (this.game.battle() && !this.game.battle()?.winner) void this.game.load();
  }

  async make(event: Event, name: string): Promise<void> {
    event.preventDefault();
    const address = await this.game.make(name.trim(), this.level());
    if (address) location.assign(address);
  }

  join(event: Event, name: string): void {
    event.preventDefault();
    void this.game.join(name.trim());
  }

  async send(url: string): Promise<void> {
    if (this.canShare) {
      // Fails when people change their mind
      await navigator.share({ title: this.translate.instant('BATTLE.TITLE'), url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(url).then(() => this.copied.set(true), () => undefined);
  }

  statusOf(battle: Battles[number]): string {
    if (battle.winner) return { you: 'WON', other: 'LOST', nobody: 'DRAW' }[battle.winner];
    return { ready: 'TURN', playing: 'PLAYING', done: 'WAIT' }[battle.you.state];
  }

  clock(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  miles(distance: number): string {
    const format = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
    return (Math.max(0, distance) / 10).toLocaleString(this.language.current(), format);
  }

  form(n: number): string {
    return n === 1 ? 'ONE' : 'MANY';
  }

  peopleText(n: number): string {
    return this.translate.instant(`PEOPLE.${this.form(n)}`, { n });
  }
}
