import { Component } from '@angular/core';

/** Everything on the board that never changes: water, coast, and the drawings of boats and people. */
@Component({
  selector: 'g[app-scenery]',
  templateUrl: './scenery.html',
})
export class Scenery {}
