import { Injectable, inject, signal } from '@angular/core';
import { Route } from '@rescue-boat/shared/sea';
import { StorageService } from './storage.service';

const DAILY_KEY = 'rescue-boat-daily';

export interface DailyResult {
  /** Most people rescued before seeing the computer's route. 0 until the first trip. */
  best: number;
  route: Route;
  seenComputer: boolean;
}

const NOTHING: DailyResult = { best: 0, route: [], seenComputer: false };

/** The day as a number, such as 20270131. It is also the seed of that day's sea. */
export const dayNumber = (date: Date) =>
  date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();

/** Results of the daily puzzles. Remembered between visits. */
@Injectable({ providedIn: 'root' })
export class DailyService {
  private readonly storage = inject(StorageService);
  private readonly results = signal<Record<string, DailyResult>>(this.load());

  result(day: number): DailyResult {
    return this.results()[day] ?? NOTHING;
  }

  update(day: number, change: Partial<DailyResult>): void {
    this.results.update((all) => ({ ...all, [day]: { ...this.result(day), ...change } }));
    this.storage.write(DAILY_KEY, JSON.stringify(this.results()));
  }

  /** Days played in a row, up to today. Not having played yet today doesn't break it. */
  streak(): number {
    const date = new Date();
    const played = () => this.result(dayNumber(date)).best > 0;
    if (!played()) date.setDate(date.getDate() - 1);
    let days = 0;
    for (; played(); date.setDate(date.getDate() - 1)) days++;
    return days;
  }

  /** Leaves out anything that isn't a result. */
  private load(): Record<string, DailyResult> {
    let saved: unknown = null;
    try {
      saved = JSON.parse(this.storage.read(DAILY_KEY) ?? 'null');
    } catch {
      // Not ours, or damaged
    }
    const valid = Object.entries((saved ?? {}) as Record<string, DailyResult | null>).filter(
      ([, r]) =>
        Number.isInteger(r?.best) && Array.isArray(r?.route) && r.route.every(Number.isInteger)
    );
    return Object.fromEntries(valid) as Record<string, DailyResult>;
  }
}
