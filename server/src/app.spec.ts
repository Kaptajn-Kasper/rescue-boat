import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { migrate } from './db/database.ts';

describe('server', () => {
  let webRoot: string;
  let db: DatabaseSync;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    webRoot = mkdtempSync(join(tmpdir(), 'rescue-boat-web-'));
    writeFileSync(join(webRoot, 'index.html'), '<app-root>');
    writeFileSync(join(webRoot, 'main-ABCD1234.js'), '');
    db = new DatabaseSync(':memory:');
    migrate(db, join(import.meta.dirname, '../migrations'), '');
    app = buildApp({ db, origin: 'https://example.com', webRoot });
  });
  afterEach(async () => {
    await app.close();
    if (db.isOpen) db.close();
    rmSync(webRoot, { recursive: true });
  });

  it('is healthy only while the database answers', async () => {
    const healthy = await app.inject('/api/health');
    expect(healthy.statusCode).toBe(200);
    expect(healthy.json()).toEqual({ status: 'ok' });
    expect(healthy.headers['cache-control']).toBe('no-store');

    db.close();
    const broken = await app.inject('/api/health');
    expect(broken.statusCode).toBe(500);
    expect(broken.json()).toEqual({ error: 'internal' });
  });

  it('serves the start page for addresses inside the app', async () => {
    for (const url of ['/', '/some/page?x=a.b']) {
      const page = await app.inject(url);
      expect(page.statusCode).toBe(200);
      expect(page.body).toBe('<app-root>');
      expect(page.headers['cache-control']).toBe('no-cache');
      expect(page.headers['content-security-policy']).toContain("default-src 'self'");
    }
  });

  it('answers 404 for unknown files and API paths', async () => {
    for (const url of ['/missing.js', '/api/missing']) {
      const missing = await app.inject(url);
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ error: 'not-found' });
    }
  });

  it('lets browsers keep only files with a hash in their name', async () => {
    const script = await app.inject('/main-ABCD1234.js');
    expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });
});
