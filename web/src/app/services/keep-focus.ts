import { ElementRef, afterEveryRender, inject } from '@angular/core';

/**
 * Keeps the place of people who use a keyboard or a screen reader. When the control they are on
 * disappears or is disabled, focus moves to `next`, and not to the top of the page.
 * While `busy`, it waits: the control may come back.
 */
export function keepFocus(next: (host: HTMLElement) => HTMLElement | SVGElement | null, busy = () => false): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  let current: HTMLElement | null = null;
  let lost = false;
  const gone = (element: HTMLElement) => !element.isConnected || element.matches(':disabled');

  host.addEventListener('focusin', (event) => {
    current = event.target as HTMLElement;
    lost = false;
  });
  afterEveryRender(() => {
    if (!current) return;
    lost ||= gone(current);
    if (!lost || busy()) return;
    const target = gone(current) ? next(host) : current;
    lost = false;
    current = null;
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    // The sea is already where people are looking
    target.focus({ preventScroll: target instanceof SVGElement });
  });
}
