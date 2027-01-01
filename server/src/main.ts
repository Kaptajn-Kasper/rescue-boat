import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { openDatabase } from './db/database.ts';

// The same from src/ in development and from dist/ when built
const root = join(import.meta.dirname, '..');
const webRoot = join(root, '../web/dist');

const config = readConfig(process.env);
const db = openDatabase(config.dataDir, join(root, 'migrations'));
const app = buildApp({
  db,
  origin: config.origin,
  webRoot: existsSync(webRoot) ? webRoot : undefined,
  logger: true,
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await app.close();
    db.close();
    process.exit(0);
  });
}

await app.listen({ host: '0.0.0.0', port: config.port });
app.log.info(`Serving ${config.origin}`);
