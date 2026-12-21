const { MongoClient } = require('mongodb');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: pause } = require('node:timers/promises');
const { once } = require('node:events');
const net = require('node:net');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
async function fixture(t, offline = false) {
  const uploads = await mkdtemp(join(tmpdir(), 'pmb-uploads-'));
  t.after(() => rm(uploads, { recursive: true, force: true }));
  const uri = offline
    ? 'mongodb://127.0.0.1:1'
    : process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
  const name = 'pmb_test_' + randomUUID().replaceAll('-', '');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
  const db = client.db(name);
  if (!offline) {
    await client.connect();
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
  }
  async function start(env = {}, prefix = '') {
    const listener = net.createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    listener.close();
    const base = 'http://127.0.0.1:' + port;
    const child = spawn(process.execPath, ['dist/server.js'], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        SEED_DEMO: 'true',
        PUBLIC_URL: base + prefix,
        SMTP_URL: '',
        MAIL_FROM: '',
        LEGACY_U1_EMAIL: '',
        SEASPIDER_ISSUER: '',
        SEASPIDER_CLIENT_ID: '',
        SEASPIDER_CLIENT_SECRET: '',
        UPLOADS_DIR: uploads,
        ...env,
        MONGODB_URI: uri,
        MONGODB_DB: name,
      },
      stdio: 'inherit',
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const done = once(child, 'exit');
        child.kill();
        await done;
      }
    });
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(base + (offline ? '/health/live' : '/health/ready'))
          .then((r) => r.ok)
          .catch(() => false)
      )
        return base + prefix;
      await pause(100);
    }
    throw Error('Testserver nicht bereit');
  }
  return { start, db, uploads };
}
module.exports = { fixture };
