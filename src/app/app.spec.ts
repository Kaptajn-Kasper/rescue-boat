import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import da from '../assets/i18n/da.json';
import en from '../assets/i18n/en.json';
import { App } from './app';

const keys = (texts: object, prefix = ''): string[] =>
  Object.entries(texts).flatMap(([key, value]) =>
    typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [prefix + key]
  );

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [App], providers: [provideTranslateService()] });
  });

  it('starts with the daily sea and nobody on the route', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelectorAll('.spot').length).toBe(22);
    expect(page.querySelectorAll('.spot[aria-pressed="true"]').length).toBe(0);
  });

  it('has the same texts in Danish and English', () => {
    expect(keys(da)).toEqual(keys(en));
  });
});
