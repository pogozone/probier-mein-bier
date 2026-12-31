import http from 'node:http';
import { databaseErrorResponse } from './database-errors';
import { client, initialize, ping } from './database';
import { base, config } from './config';
import { HttpError, send, serve } from './http';
import { route } from './routes';
import { initializeUploads } from './uploads';
import { recoverDeletions } from './beer-lifecycle';
import { recoverStockOperations, sendDueReminders } from './request-lifecycle';
import { recoverContactPurges, recoverAccountDeletions } from './privacy';
let ready = false,
  stopping = false;
function log(event: string, error?: unknown, operation?: string) {
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      event,
      port: config.port,
      error: error instanceof Error ? error.name : undefined,
      code: (error as NodeJS.ErrnoException)?.code,
      operation,
    }),
  );
}
async function connect() {
  while (!stopping && !ready) {
    try {
      try {
        await initializeUploads();
      } catch (error) {
        log('uploads_init_failed', error);
        throw error;
      }
      await initialize();
      await recoverStockOperations();
      await recoverDeletions();
      await recoverContactPurges();
      await recoverAccountDeletions();
      ready = true;
      log('database_ready');
      if (process.env.NODE_ENV !== 'test' || process.env.TEST_REMINDERS === '1')
        void remind();
    } catch (error) {
      log('database_init_failed', error);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
let reminding = false;
async function remind() {
  if (
    !ready ||
    stopping ||
    reminding ||
    (process.env.NODE_ENV === 'test' && process.env.TEST_REMINDERS !== '1')
  )
    return;
  reminding = true;
  try {
    await recoverDeletions();
    await recoverContactPurges();
    await recoverAccountDeletions();
    await sendDueReminders();
  } catch (error) {
    log('review_reminder_failed', error);
  } finally {
    reminding = false;
  }
}
const reminderTimer = setInterval(
  () => void remind(),
  process.env.NODE_ENV === 'test' && process.env.TEST_REMINDERS === '1'
    ? 100
    : 3600000,
);
reminderTimer.unref();
const server = http.createServer(async (req, res) => {
  let operation = 'other';
  try {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY');
    if (base.protocol === 'https:') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
    const url = new URL(req.url || '/', 'http://localhost');
    if (base.pathname !== '/') {
      if (url.pathname === base.pathname.slice(0, -1)) {
        res.writeHead(308, { Location: base.href + url.search });
        res.end();
        return;
      }
      if (url.pathname.startsWith(base.pathname))
        url.pathname = url.pathname.slice(base.pathname.length - 1);
    }
    const adminPath =
      /^\/api\/admin\/(beers|users|requests|reviews|audit|statistics|system)(?:\/|$)/.exec(
        url.pathname,
      );
    if (adminPath) operation = 'admin/' + adminPath[1];
    else if (url.pathname.startsWith('/api/')) operation = 'api';
    else if (url.pathname.startsWith('/health/')) operation = 'health';
    if (req.method === 'GET' && url.pathname === '/health/live')
      return send(res, 200, { status: 'live' });
    if (req.method === 'GET' && url.pathname === '/health/ready') {
      if (!ready)
        throw new HttpError(
          503,
          'Datenbank oder Bildspeicher wird initialisiert. Serverprotokoll prüfen.',
        );
      await ping();
      return send(res, 200, { status: 'ready', mongodb: 'ok' });
    }
    if (url.pathname.startsWith('/api/')) {
      if (!ready)
        throw new HttpError(
          503,
          'Datenbank oder Bildspeicher ist noch nicht bereit. Bitte erneut versuchen.',
        );
      return await route(req, res, url);
    }
    if (req.method === 'GET') {
      operation = 'static';
      if (await serve(res, url.pathname)) return;
    }
    throw new HttpError(404, 'Nicht gefunden.');
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
      return send(res, error.status, { error: error.message });
    }
    const databaseError = databaseErrorResponse(error);
    if (databaseError?.status === 409)
      return send(res, 409, { error: databaseError.error });
    log('request_failed', error, operation);
    if (databaseError)
      return send(res, databaseError.status, { error: databaseError.error });
    send(res, 500, { error: 'Interner Serverfehler.' });
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 1000;
server.on('error', (error) => {
  log('listen_failed', error);
  process.exit(1);
});
server.listen(config.port, () => {
  log('listening');
  void connect();
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stopping = true;
    clearInterval(reminderTimer);
    ready = false;
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  });
