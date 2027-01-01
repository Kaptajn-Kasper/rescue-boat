import { Component, inject, input } from '@angular/core';
import darkLogo from '@kaptajn-kasper/brand/logos/playful-primary-dark.png';
import lightLogo from '@kaptajn-kasper/brand/logos/playful-primary-light.png';
import { TranslateModule } from '@ngx-translate/core';
import { LanguageService } from '../services/language.service';

/** The logo, the title and the language button. */
@Component({
  selector: 'app-page-top',
  imports: [TranslateModule],
  template: `
    <a href="/" [attr.aria-label]="'HOME_LINK' | translate">
      <picture>
        <source [attr.srcset]="logo.dark" media="(prefers-color-scheme: dark)" />
        <img [src]="logo.light" alt="Kaptajn Kasper" width="1024" height="410" />
      </picture>
    </a>
    <h1>{{ title() | translate }}</h1>
    <button type="button" (click)="language.toggle()" [attr.aria-label]="'LANGUAGE' | translate">
      {{ language.current() === 'da' ? 'DA' : 'EN' }}
    </button>
  `,
  styleUrl: './page-top.scss',
})
export class PageTop {
  readonly title = input.required<string>();
  readonly language = inject(LanguageService);
  readonly logo = { light: lightLogo, dark: darkLogo };
}
