const test = require('node:test');
const assert = require('node:assert/strict');
const { SMTPServer } = require('smtp-server');
const { fixture } = require('./harness');

test('Anmeldecode und Sitzung hinter HTTPS-Proxy mit zentralem Maildienst', async (t) => {
  const messages = [];
  let rejectMail = false;
  const smtp = new SMTPServer({
    disabledCommands: ['STARTTLS', 'AUTH'],
    authOptional: true,
    onData(stream, session, done) {
      let text = '';
      stream.on('data', (chunk) => (text += chunk));
      stream.on('end', () => {
        if (rejectMail) return done(new Error('Rejected'));
        messages.push({ text, from: session.envelope.mailFrom.address });
        done();
      });
    },
  });
  await new Promise((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  t.after(() => smtp.close());
  const { start } = await fixture(t);
  const origin = 'https://test.example';
  const base = await start({
    NODE_ENV: 'production',
    PUBLIC_URL: origin + '/probier-mein-bier/',
    SMTP_URL:
      'smtp://127.0.0.1:' + smtp.server.address().port + '/?ignoreTLS=true',
    MAIL_FROM: 'app@example.org',
  });
  const call = (action, body, headers = { origin }) =>
    fetch(base + '/api/auth/' + action, {
      method: 'POST',
      headers: { 'X-PMB': '1', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  const address = { email: 'pmb@example.org' };
  const rejected = await call('pin', address, {
    origin: 'https://different.example',
  });
  assert.equal(rejected.status, 403);
  assert.match((await rejected.json()).error, /Webadresse/);
  assert.equal(messages.length, 0);

  const first = await call('pin', address);
  assert.equal(first.status, 200);
  const pin = messages[0].text.match(/lautet (\d{6})/)[1];
  assert.equal(messages[0].from, 'app@example.org');
  const pending = first.headers.getSetCookie()[0];
  assert.match(pending, /Path=\/probier-mein-bier\//);
  assert.match(pending, /; Secure/);
  const login = await call(
    'verify',
    { pin },
    { origin, cookie: pending.split(';')[0] },
  );
  assert.equal(login.status, 200);
  const session = login.headers
    .getSetCookie()
    .find((value) => /_sid=/.test(value));
  assert.ok(session);
  const bootstrap = await fetch(base + '/api/bootstrap', {
    headers: { cookie: session.split(';')[0] },
  });
  assert.ok((await bootstrap.json()).currentUserId);

  rejectMail = true;
  const failed = await call('pin', { email: 'failure@example.org' });
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.getSetCookie().length, 0);
});

test('Lokales Platform-Profil startet trotz NODE_ENV=production über HTTP', async (t) => {
  const { start } = await fixture(t);
  const base = await start({ NODE_ENV: 'production' });
  assert.match(base, /^http:\/\/127\.0\.0\.1:/);
  const ready = await fetch(base + '/health/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('strict-transport-security'), null);
  const bootstrap = await fetch(base + '/api/bootstrap');
  assert.equal(bootstrap.status, 200);
});
