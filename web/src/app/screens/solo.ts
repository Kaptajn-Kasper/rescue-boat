import { Component, ElementRef, afterRenderEffect, computed, inject, viewChild } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SeaBoard } from '../board/sea-board';
import { LEVELS } from '@rescue-boat/shared/sea';
import { PageTop } from '../components/page-top';
import { GameService } from '../services/game.service';
import { keepFocus } from '../services/keep-focus';
import { LanguageService } from '../services/language.service';
import { Planner } from '../services/planner';

@Component({
  selector: 'app-solo',
  imports: [PageTop, SeaBoard, TranslateModule],
  templateUrl: './solo.html',
  styleUrl: './screen.scss',
  providers: [{ provide: Planner, useExisting: GameService }],
  host: { '(document:visibilitychange)': 'game.checkDay()' },
})
export class SoloScreen {
  readonly game = inject(GameService);
  readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly result = viewChild.required<ElementRef<HTMLElement>>('result');
  private readonly actions = viewChild.required<ElementRef<HTMLElement>>('actions');
  readonly levels = LEVELS;

  readonly headline = computed(() => {
    const you = this.game.people();
    const computer = this.game.computerPeople();
    if (you > computer) return 'BEAT';
    if (you === computer) return 'MATCH';
    if (you >= computer * 0.9) return 'CLOSE';
    return you >= computer * 0.8 ? 'GOOD' : 'SAFE';
  });

  readonly bars = computed(() => {
    const you = this.game.people();
    const computer = this.game.computerPeople();
    const most = Math.max(you, computer);
    return [
      { who: 'YOU', people: you, share: you / most },
      { who: 'COMPUTER', people: computer, share: computer / most },
    ];
  });

  constructor() {
    keepFocus((host) => host.querySelector('svg'));
    // On a phone the result is below the screen. On its side, the buttons after it are too
    afterRenderEffect(() => {
      if (this.game.phase() !== 'home') return;
      for (const part of [this.actions(), this.result()]) part.nativeElement.scrollIntoView?.({ block: 'nearest' });
    });
  }

  /** What the first button does: sets sail, skips to the harbour, or goes back to planning. */
  next(): void {
    const phase = this.game.phase();
    if (phase === 'planning') this.game.setSail();
    else if (phase === 'sailing') this.game.arrive();
    else this.game.improve();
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
