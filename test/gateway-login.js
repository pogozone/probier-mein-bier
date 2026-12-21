const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { fixture } = require('./harness');

test('Anmeldecode und Sitzung hinter HTTPS-Proxy mit zentralem Maildienst', async (t) => {
  const token = 'c'.repeat(64);
  const messages = [];
  let failGateway = false;
  const gateway = http
    .createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      messages.push({
        auth: req.headers.authorization,
        ...JSON.parse(Buffer.concat(chunks)),
      });
      res.writeHead(failGateway ? 502 : 200, {
        'Content-Type': 'application/json',
      });
      res.end(
        JSON.stringify(
          failGateway
            ? { ok: false, code: 'smtp_delivery_failed' }
            : { ok: true, code: 'accepted' },
        ),
      );
    })
    .listen(0, '127.0.0.1');
  t.after(() => gateway.close());
  await once(gateway, 'listening');

  const { start } = await fixture(t);
  const origin = 'https://test.example';
  const base = await start({
    PUBLIC_URL: origin + '/probier-mein-bier/',
    MAIL_GATEWAY_URL:
      'http://127.0.0.1:' + gateway.address().port + '/send.php',
    MAIL_GATEWAY_TOKEN: token,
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
  assert.equal(messages[0].auth, 'Bearer ' + token);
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

  failGateway = true;
  const failed = await call('pin', { email: 'failure@example.org' });
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.getSetCookie().length, 0);
});
