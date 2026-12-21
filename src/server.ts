import http from 'node:http';
import { MongoError, MongoServerError } from 'mongodb';
import { client, initialize, ping } from './database';
import { base, config } from './config';
import { HttpError, send, serve } from './http';
import { route } from './routes';
import { initializeUploads } from './uploads';
import { recoverDeletions } from './beer-lifecycle';
import { recoverStockOperations, sendDueReminders } from './request-lifecycle';
let ready = false,
  stopping = false;
function log(event: string, error?: unknown) {
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      event,
      port: config.port,
      error: error instanceof Error ? error.name : undefined,
      code: (error as NodeJS.ErrnoException)?.code,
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
  try {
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
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
    );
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
    if (req.method === 'GET' && (await serve(res, url.pathname))) return;
    throw new HttpError(404, 'Nicht gefunden.');
  } catch (error) {
    if (error instanceof HttpError)
      return send(res, error.status, { error: error.message });
    if (error instanceof MongoServerError && error.code === 11000)
      return send(res, 409, { error: 'Eintrag bereits vorhanden.' });
    log('request_failed', error);
    if (error instanceof MongoError)
      return send(res, 503, {
        error:
          'MongoDB nicht verfügbar. Verbindung und Serverprotokoll prüfen.',
      });
    send(res, 500, { error: 'Interner Serverfehler.' });
  }
});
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
