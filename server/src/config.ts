export interface Config {
  /** The address people use, e.g. https://rescue-boat.kaptajnkasper.net. */
  origin: string;
  port: number;
  dataDir: string;
}

export function readConfig(env: Record<string, string | undefined>): Config {
  return {
    origin: readOrigin(env['ORIGIN']),
    port: Number(env['PORT'] ?? 8080),
    dataDir: env['DATA_DIR'] ?? '/data',
  };
}

function readOrigin(value: string | undefined): string {
  if (!value) throw new Error('ORIGIN is not set; it must be the address of the site, like https://example.com');
  const url = URL.parse(value);
  // HTTPS, as the secret cookies will need it, with localhost as the exception
  const secure = url?.protocol === 'https:' || (url?.protocol === 'http:' && url.hostname === 'localhost');
  if (!url || !secure || url.origin !== value) {
    throw new Error(`ORIGIN must be an https address without a path or a final slash, not "${value}"`);
  }
  return value;
}
