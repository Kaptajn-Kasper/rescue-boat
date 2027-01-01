import { Component, ElementRef, afterRenderEffect, computed, inject, viewChild } from '@angular/core';
import darkLogo from '@kaptajn-kasper/brand/logos/playful-primary-dark.png';
import lightLogo from '@kaptajn-kasper/brand/logos/playful-primary-light.png';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SeaBoard } from './board/sea-board';
import { LEVELS } from '@rescue-boat/shared/sea';
import { GameService } from './services/game.service';
import { LanguageService } from './services/language.service';

@Component({
  selector: 'app-root',
  imports: [SeaBoard, TranslateModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: { '(document:visibilitychange)': 'game.checkDay()' },
})
export class App {
  readonly game = inject(GameService);
  readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly result = viewChild.required<ElementRef<HTMLElement>>('result');
  readonly levels = LEVELS;
  readonly logo = { light: lightLogo, dark: darkLogo };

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
    // On a phone the result is below the screen
    afterRenderEffect(() => {
      if (this.game.phase() === 'home') this.result().nativeElement.scrollIntoView?.({ block: 'nearest' });
    });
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
