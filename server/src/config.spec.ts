import { describe, expect, it } from 'vitest';
import { readConfig } from './config.ts';

describe('readConfig', () => {
  it('needs only the address', () => {
    expect(readConfig({ ORIGIN: 'https://example.com' })).toEqual({
      origin: 'https://example.com',
      port: 8080,
      dataDir: '/data',
    });
    expect(readConfig({ ORIGIN: 'http://localhost:4200' }).origin).toBe('http://localhost:4200');
  });

  it.each([undefined, '', 'example.com', 'http://example.com', 'https://example.com/', 'https://example.com/app'])(
    'refuses %s as address',
    (ORIGIN) => expect(() => readConfig({ ORIGIN })).toThrow(/ORIGIN/)
  );
});
