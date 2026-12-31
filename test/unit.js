process.env.NODE_ENV = 'test';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { settings, publicUrl, seaIssuerUrl, localOidcHttp, oidcEndpointAllowed } = require('../dist/config');
const { sensory, limits } = require('../dist/sensory');
test('Konfiguration', () => {
  assert.equal(settings({}).port, 3411);
  for (const env of [
    { PORT: '0' },
    { PORT: 'abc' },
    { MONGODB_DB: '../x' },
    { MONGODB_URI: 'http://x' },
    { SEED_DEMO: 'yes' },
  ])
    assert.throws(() => settings(env));
});
test('Platform: lokales HTTP mit NODE_ENV=production, externe URL nur HTTPS', () => {
  const env = { NODE_ENV: 'production' };
  for (const host of ['127.0.0.1', 'localhost', '[::1]'])
    assert.equal(publicUrl({ ...env, PUBLIC_URL: 'http://' + host + ':3411/' }, 3411).protocol, 'http:');
  assert.equal(publicUrl({ ...env, PUBLIC_URL: 'https://example.org/probier-mein-bier/' }, 3411).href, 'https://example.org/probier-mein-bier/');
  for (const url of [undefined, '', 'http://example.org/', 'http://localhost.example.org/', 'http://192.168.1.1/', 'https://user:pass@example.org/', 'https://example.org/?token=x'])
    assert.throws(() => publicUrl({ ...env, PUBLIC_URL: url }, 3411));
});
test('Lokale SeaSpider-HTTP-URL auch im Platform-Produktionsmodus, öffentliche nur HTTPS', () => {
  const local = new URL('http://127.0.0.1:3411/');
  const external = new URL('https://www.example.org/probier-mein-bier/');
  for (const host of ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal', 'seaspider', 'platform-seaspider', '172.21.0.1', '192.168.1.1']) {
    const url = 'http://' + host + ':3410/seaspider';
    assert.ok(seaIssuerUrl(url, local));
    assert.ok(localOidcHttp(local, new URL(url)));
    assert.equal(seaIssuerUrl(url, external), null);
  }
  for (const url of ['http://example.org/', 'http://localhost.example.org/', 'http://localhost:3410/?token=x', 'http://user:pass@localhost:3410/'])
    assert.equal(seaIssuerUrl(url, local), null);
  assert.ok(seaIssuerUrl('https://example.org/seaspider', local));
  assert.ok(seaIssuerUrl('https://example.org/seaspider', external));
  const configured = new URL('http://127.0.0.1:3410/seaspider');
  assert.equal(oidcEndpointAllowed('http://127.0.0.1:3410/seaspider/token', configured), true);
  assert.equal(oidcEndpointAllowed('http://127.0.0.1:3412/token', configured), false);
  assert.equal(oidcEndpointAllowed('http://example.org/token', configured), false);
});
test('Leere und einzelne Verkostung', () => {
  assert.equal(sensory([], 'u1'), null);
  assert.equal(sensory([limits], 'u1').metrics[0].deviation, null);
});
test('Mittelwert, eigene Punkte und Populationsstreuung', () => {
  const rows = [
    { ...limits, reviewerId: 'u1' },
    { ...limits, reviewerId: 'u2', flavor: 12 },
  ];
  assert.deepEqual(sensory(rows, 'u2').metrics[2], {
    key: 'flavor',
    mean: 16,
    own: 12,
    max: 20,
    deviation: 4,
    median: 16,
    distribution: Array.from({length: 21}, (_, score) => ({score, count: score === 12 || score === 20 ? 1 : 0})),
  });
});
const { mailSettings } = require('../dist/mail');
test('SMTP nur mit gültigem Endpunkt und Absender', () => {
  const env = {
    SMTP_URL: 'smtp://mail-relay:587/?ignoreTLS=true',
    MAIL_FROM: 'app@example.org',
  };
  assert.deepEqual(mailSettings(env), {
    url: env.SMTP_URL,
    from: env.MAIL_FROM,
  });
  for (const SMTP_URL of ['', 'http://host', 'smtp://', 'smtp://host:99999'])
    assert.equal(mailSettings({ ...env, SMTP_URL }), null);
  assert.equal(mailSettings({ ...env, MAIL_FROM: '' }), null);
});
test('Bilddecoder akzeptiert echte Fotos, normalisiert und begrenzt sie', async () => {
  const { normalizedImage, maxImageBytes } = require('../dist/uploads');
  const sharp = require('sharp');
  const original = sharp({
    create: { width: 2000, height: 10, channels: 3, background: 'red' },
  });
  for (const format of ['jpeg', 'png', 'webp']) {
    const bytes = await original.clone().toFormat(format).toBuffer();
    const result = await normalizedImage(
      'data:image/' + format + ';base64,' + bytes.toString('base64'),
    );
    const meta = await sharp(result).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, 1800);
  }
  for (const image of [
    'data:image/jpeg;base64,AAAA',
    'data:image/svg+xml;base64,AAAA',
    'data:image/png;base64,abc=',
    '=',
  ])
    await assert.rejects(normalizedImage(image), { status: 400 });
  await assert.rejects(
    normalizedImage(
      'data:image/jpeg;base64,' +
        Buffer.alloc(maxImageBytes + 1).toString('base64'),
    ),
    { status: 413 },
  );
});
test(
  'Bildspeicher verweigert fehlende Schreibrechte',
  { skip: process.getuid?.() === 0 },
  async () => {
    const { mkdtemp, chmod, rm } = require('node:fs/promises');
    const { tmpdir } = require('node:os');
    const { join } = require('node:path');
    const { spawnSync } = require('node:child_process');
    const dir = await mkdtemp(join(tmpdir(), 'pmb-readonly-'));
    try {
      await chmod(dir, 0o500);
      const r = spawnSync(
        process.execPath,
        [
          '-e',
          "require('./dist/uploads').initializeUploads().then(()=>process.exit(0),e=>{console.log(e.code);process.exit(1)})",
        ],
        { env: { ...process.env, UPLOADS_DIR: dir }, encoding: 'utf8' },
      );
      assert.equal(r.status, 1);
      assert.match(r.stdout, /EACCES/);
    } finally {
      await chmod(dir, 0o700);
      await rm(dir, { recursive: true });
    }
  },
);

test('MongoDB-Abfragefehler, Zeitlimit und Verbindungsfehler werden unterschieden', () => {
  const {
    MongoServerError,
    MongoNetworkError,
    MongoServerSelectionError,
    MongoOperationTimeoutError,
  } = require('mongodb');
  const { databaseErrorResponse } = require('../dist/database-errors');
  const rejected = databaseErrorResponse(
    new MongoServerError({ code: 9, errmsg: 'private unzulässige Abfrage' }),
  );
  assert.equal(rejected.status, 500);
  assert.match(rejected.error, /MongoDB-Code 9/);
  assert.doesNotMatch(rejected.error, /private|nicht erreichbar/);
  assert.equal(
    databaseErrorResponse(new MongoNetworkError('offline')).status,
    503,
  );
  assert.equal(
    databaseErrorResponse(
      new MongoServerSelectionError('offline', { error: null }),
    ).status,
    503,
  );
  assert.equal(
    databaseErrorResponse(new MongoOperationTimeoutError('timeout')).status,
    504,
  );
  assert.equal(
    databaseErrorResponse(
      new MongoServerError({ code: 11000, errmsg: 'duplicate' }),
    ).status,
    409,
  );
});
