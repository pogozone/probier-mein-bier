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
