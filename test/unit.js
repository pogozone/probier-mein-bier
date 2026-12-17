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
const { apacheMail, mailSettings } = require('../dist/mail');
test('Apache SetEnv mit STARTTLS, Sonderzeichen und Absender', () => {
  const fields = apacheMail(`SetEnv SMTP_HOST "smtp2.easywan.net"
 SetEnv SMTP_PORT "587"
 SetEnv SMTP_USER "pop1008-1"
 SetEnv SMTP_PASS "test # $ %"
 SetEnv SITE_DOMAIN "emaz.de"`);
  const result = mailSettings(fields);
  assert.equal(result.from, 'noreply@emaz.de');
  assert.deepEqual(result.options, {
    host: 'smtp2.easywan.net',
    port: 587,
    secure: false,
    requireTLS: true,
    auth: { user: 'pop1008-1', pass: 'test # $ %' },
  });
  assert.equal(mailSettings({ ...fields, SMTP_PASS: '' }), null);
  assert.equal(
    mailSettings({ ...fields, MAIL_FROM: 'post@example.org' }).from,
    'post@example.org',
  );
  assert.throws(() => apacheMail('SetEnv SMTP_PASS x\nSetEnv SMTP_PASS y'));
});
