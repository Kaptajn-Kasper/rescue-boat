import type { DatabaseSync } from 'node:sqlite';
import fastifyStatic from '@fastify/static';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Health, type ApiErrorBody, type ErrorCode } from '@rescue-boat/shared';
import fastify, { LogController, type FastifyError, type FastifyServerOptions } from 'fastify';
import { ApiError } from './errors.ts';

export interface AppOptions {
  db: DatabaseSync;
  /** The built Angular app. Left out in development, where `ng serve` has it. */
  webRoot?: string;
  logger?: FastifyServerOptions['logger'];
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

export function buildApp({ db, webRoot, logger = false }: AppOptions) {
  const app = fastify({
    logger,
    // Problems are logged, visits are not
    logController: new LogController({ disableRequestLogging: true }),
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.addHook('onRequest', async (_request, reply) => {
    reply.headers({
      'cache-control': 'no-store',
      'content-security-policy': CONTENT_SECURITY_POLICY,
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-content-type-options': 'nosniff',
    });
  });

  app.get('/api/health', { schema: { response: { 200: Health } } }, async () => {
    db.prepare('SELECT count(*) FROM sqlite_schema').get();
    return { status: 'ok' as const };
  });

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
  return status < 500 ? 'bad-request' : 'internal';
}
