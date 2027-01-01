import { Component } from '@angular/core';
import { BattleScreen } from './screens/battle';
import { SoloScreen } from './screens/solo';

/** Solo games are at /, and battles at /battle and /battle/<id>. */
@Component({
  selector: 'app-root',
  imports: [BattleScreen, SoloScreen],
  template: `
    @if (battle) {
    <app-battle [id]="battle[1] ?? ''" />
    } @else {
    <app-solo />
    }
  `,
})
export class App {
  readonly battle = /^\/battle(?:\/([^/]*))?\/?$/.exec(location.pathname);
}
