import type { DatabaseSync } from 'node:sqlite';
import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Health, type ApiErrorBody, type ErrorCode } from '@rescue-boat/shared';
import fastify, { LogController, type FastifyError, type FastifyServerOptions } from 'fastify';
import { Store } from './db/store.ts';
import { ApiError } from './errors.ts';
import { battleRoutes } from './routes.ts';

export interface AppOptions {
  db: DatabaseSync;
  /** The address of the site, like https://example.com. */
  origin: string;
  /** The built Angular app. Left out in development, where `ng serve` has it. */
  webRoot?: string;
  logger?: FastifyServerOptions['logger'];
  /** The time in milliseconds. Only tests have another one. */
  clock?: () => number;
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // Angular adds each component's styles as a <style> element
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/** Angular puts a hash of the content in these names (main-ABCD1234.js), so they never change. */
const HASHED_NAME = /-[A-Z0-9]{8}\.[a-z0-9]+$/;

export const BATTLE_LIFETIME = 30 * 24 * 3600_000;

export function buildApp({ db, origin, webRoot, logger = false, clock = Date.now }: AppOptions) {
  const app = fastify({
    logger,
    // Problems are logged, visits are not
    logController: new LogController({ disableRequestLogging: true }),
    // Only Caddy, which tells who the visitor is. For the rate limits
    trustProxy: (_address, hop) => hop === 0,
    bodyLimit: 10_000,
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.addHook('onRequest', async (request, reply) => {
    reply.headers({
      'cache-control': 'no-store',
      'content-security-policy': CONTENT_SECURITY_POLICY,
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-content-type-options': 'nosniff',
    });
    // Changes must come from our own pages
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.origin !== origin) {
      throw new ApiError(403, 'not-allowed');
    }
  });

  const store = new Store(db);
  app.register(fastifyCookie);
  app.register(fastifyRateLimit, { global: false });
  app.register(
    async (api) => {
      api.get('/health', { schema: { response: { 200: Health } } }, async () => {
        if (!store.isAnswering()) throw new ApiError(500, 'internal');
        return { status: 'ok' as const };
      });
      api.register(battleRoutes(store, clock), { prefix: '/battles' });
    },
    { prefix: '/api' }
  );

  const cleanUp = () => store.deleteBattlesBefore(clock() - BATTLE_LIFETIME);
  const cleaning = setInterval(() => {
    try {
      cleanUp();
    } catch (e) {
      app.log.error(e);
    }
  }, 3600_000).unref();
  app.addHook('onReady', async () => cleanUp());
  app.addHook('onClose', async () => clearInterval(cleaning));

  if (webRoot) {
    app.register(fastifyStatic, {
      root: webRoot,
      cacheControl: false,
      setHeaders: (reply, path) => {
        reply.header(
          'cache-control',
          HASHED_NAME.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'
        );
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    // Addresses inside the app get the start page; Angular shows the right screen
    const path = request.url.split('?')[0]!;
    const isPage = request.method === 'GET' && !path.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(path);
    if (webRoot && isPage) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'not-found' } satisfies ApiErrorBody);
  });

  app.setErrorHandler<FastifyError | ApiError>((error, request, reply) => {
    const status = error.statusCode ?? 500;
    // Details stay in the log
    if (status >= 500) request.log.error(error);
    return reply.code(status).send({ error: errorCode(status, error) } satisfies ApiErrorBody);
  });

  return app;
}

function errorCode(status: number, error: Error): ErrorCode {
  if (error instanceof ApiError) return error.code;
  if (status === 429) return 'too-many-requests';
  return status < 500 ? 'bad-request' : 'internal';
}
