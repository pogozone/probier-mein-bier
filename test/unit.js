process.env.NODE_ENV = 'test';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { settings } = require('../dist/config');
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
