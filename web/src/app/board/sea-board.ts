import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { Point, Route, gap } from '@rescue-boat/shared/sea';
import { GameService } from '../services/game.service';
import { Scenery } from './scenery';

/** How close a finger has to be, in the sea's own unit. */
const REACH = { spot: 7, drop: 8, leg: 5 };
const DRAG_PIXELS = 7;
const SAILING_MS = { start: 1800, perUnit: 14 };

interface Drag {
  /** Which part of the route is being pulled: 0 is from the harbour to the first stop. */
  leg: number;
  from: PointerEvent;
  to: Point | null;
  spot: number;
}

/**
 * The sea with the route on it. Tapping a spot puts it last on the route or takes it off;
 * dragging a part of the route onto a spot fits it in there.
 */
@Component({
  selector: 'app-sea-board',
  imports: [Scenery, TranslateModule],
  templateUrl: './sea-board.html',
  styleUrl: './sea-board.scss',
})
export class SeaBoard {
  readonly game = inject(GameService);
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');

  private readonly drag = signal<Drag | null>(null);
  private readonly sailed = signal(0);

  readonly spots = computed(() => {
    const { spots, distance, fuel } = this.game.sea();
    const route = this.game.route();
    const phase = this.game.phase();
    const { left } = this.game.fuel();
    const last = route.at(-1) ?? 0;
    return spots.slice(1).map((spot, i) => {
      const id = i + 1;
      const stop = route.indexOf(id);
      const room = route.length > 0 ? left + distance[last][0] : fuel;
      return {
        ...spot,
        id,
        kind: spot.people < 4 ? 'ring' : spot.people < 7 ? 'raft' : 'boat',
        onRoute: stop >= 0,
        far: phase === 'planning' && stop < 0 && distance[last][id] + distance[id][0] > room,
        rescued: stop >= 0 && (phase === 'home' || (phase === 'sailing' && stop < this.game.reached())),
      };
    });
  });

  readonly path = computed(() => this.toPath(this.game.route()));
  readonly wayHome = computed(() => this.toPath(this.game.route().slice(-1), false));
  readonly computerPath = computed(() =>
    this.game.showComputer() ? this.toPath(this.game.computerRoute() ?? []) : ''
  );

  readonly pulled = computed(() => {
    const drag = this.drag();
    if (!drag?.to) return null;
    const [a, b] = this.leg(drag.leg);
    const to = drag.spot ? this.game.sea().spots[drag.spot] : drag.to;
    return {
      path: `M${a.x} ${a.y}L${to.x} ${to.y}L${b.x} ${b.y}`,
      target: drag.spot ? to : null,
      tooFar: drag.spot > 0 && !this.game.canInsert(drag.leg, drag.spot),
    };
  });

  /** Where the boat is, and which way it is heading. */
  readonly boat = computed(() => {
    const { spots, distance } = this.game.sea();
    if (this.game.phase() !== 'sailing') return { ...spots[0], heading: 1 };
    const stops = [0, ...this.game.route(), 0];
    const leg = this.game.reached();
    let before = 0;
    for (let i = 0; i < leg; i++) before += distance[stops[i]][stops[i + 1]];
    const [a, b] = this.leg(leg);
    const part = Math.min(1, (this.sailed() - before) / gap(a, b));
    return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part, heading: b.x < a.x ? -1 : 1 };
  });

  constructor() {
    effect((onCleanup) => {
      if (this.game.phase() !== 'sailing') return;
      const frame = { id: 0 };
      onCleanup(() => cancelAnimationFrame(frame.id));
      this.sail(frame);
    });
  }

  press(event: PointerEvent): void {
    if (this.game.phase() === 'sailing' || !event.isPrimary) return;
    const leg = this.nearestLeg(this.toSea(event));
    if (leg < 0) return;
    this.drag.set({ leg, from: event, to: null, spot: 0 });
    this.svg().nativeElement.setPointerCapture(event.pointerId);
  }

  /** Lets a finger on the route drag it. Everywhere else it scrolls the page. */
  holdPage(event: TouchEvent): void {
    if (this.drag() && event.cancelable) event.preventDefault();
  }

  move(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag) return;
    const { clientX, clientY } = drag.from;
    if (!drag.to && Math.hypot(event.clientX - clientX, event.clientY - clientY) < DRAG_PIXELS) return;
    const to = this.toSea(event);
    const route = this.game.route();
    const spot = this.nearestSpot(to, REACH.drop, (id) => !route.includes(id));
    this.drag.set({ ...drag, to, spot });
    const fits = spot > 0 && this.game.canInsert(drag.leg, spot);
    this.game.message.set(spot === 0 ? 'DRAG' : fits ? 'DROP' : 'TOO_FAR');
  }

  release(event: PointerEvent): void {
    const drag = this.drag();
    this.drag.set(null);
    if (!drag?.to) this.tap(event);
    else if (drag.spot) this.game.insertAt(drag.leg, drag.spot);
    else this.game.message.set('TIP');
  }

  /** The browser took over, for example to scroll. */
  cancel(): void {
    if (this.drag()?.to) this.game.message.set('TIP');
    this.drag.set(null);
  }

  private tap(event: PointerEvent): void {
    if (event.button !== 0) return;
    const spot = this.nearestSpot(this.toSea(event), REACH.spot);
    if (spot) this.game.toggle(spot);
  }

  private sail(frame: { id: number }): void {
    const { distance } = this.game.sea();
    const stops = [0, ...this.game.route(), 0];
    const legs = stops.slice(1).map((stop, i) => distance[stops[i]][stop]);
    const total = legs.reduce((sum, leg) => sum + leg, 0);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = still ? 0 : SAILING_MS.start + total * SAILING_MS.perUnit;
    let started: number | undefined;
    const step = (now: number) => {
      started ??= now;
      const sailed = duration ? Math.min(1, (now - started) / duration) * total : total;
      let reached = 0;
      for (let sum = legs[0]; reached < legs.length - 1 && sum <= sailed; sum += legs[reached]) reached++;
      this.sailed.set(sailed);
      this.game.reached.set(reached);
      if (sailed >= total) this.game.arrive();
      else frame.id = requestAnimationFrame(step);
    };
    this.sailed.set(0);
    frame.id = requestAnimationFrame(step);
  }

  private toSea(event: PointerEvent): Point {
    const toScreen = this.svg().nativeElement.getScreenCTM()!;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(toScreen.inverse());
  }

  private nearestSpot(point: Point, reach: number, include = (_: number) => true): number {
    let nearest = 0;
    this.game.sea().spots.forEach((spot, id) => {
      const away = gap(spot, point);
      if (id > 0 && away < reach && include(id)) {
        nearest = id;
        reach = away;
      }
    });
    return nearest;
  }

  /** Measured here because phones move a touch on a line to the nearest spot. */
  private nearestLeg(point: Point): number {
    const { length } = this.game.route();
    let nearest = -1;
    let reach = REACH.leg;
    for (let i = 0; length > 0 && i <= length; i++) {
      const [a, b] = this.leg(i);
      const along = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / gap(a, b) ** 2;
      const part = Math.max(0, Math.min(1, along));
      const away = gap(point, { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
      if (away < reach) {
        nearest = i;
        reach = away;
      }
    }
    return nearest;
  }

  private leg(index: number): [Point, Point] {
    const { spots } = this.game.sea();
    const route = this.game.route();
    return [spots[route[index - 1] ?? 0], spots[route[index] ?? 0]];
  }

  private toPath(route: Route, fromHarbour = true): string {
    if (route.length === 0) return '';
    const { spots } = this.game.sea();
    const stops = fromHarbour ? [0, ...route, 0] : [...route, 0];
    return 'M' + stops.map((id) => `${spots[id].x.toFixed(2)} ${spots[id].y.toFixed(2)}`).join('L');
  }
}
